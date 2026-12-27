package api

import (
	"context"
	"encoding/json"
	"math/rand"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"mao/internal/db"
	"mao/internal/recommendations"
)

const maxSearchSuggestions = 25

var isoLanguageNames = map[string]string{
	"en": "english",
	"es": "spanish",
	"fr": "french",
	"de": "german",
	"it": "italian",
	"pt": "portuguese",
	"ja": "japanese",
	"ko": "korean",
	"zh": "chinese",
	"cn": "cantonese",
	"hi": "hindi",
	"ta": "tamil",
	"te": "telugu",
	"ml": "malayalam",
	"kn": "kannada",
	"bn": "bengali",
	"mr": "marathi",
	"pa": "punjabi",
	"ru": "russian",
	"ar": "arabic",
	"tr": "turkish",
	"th": "thai",
	"vi": "vietnamese",
	"id": "indonesian",
	"nl": "dutch",
	"sv": "swedish",
	"no": "norwegian",
	"da": "danish",
	"fi": "finnish",
	"pl": "polish",
	"cs": "czech",
	"el": "greek",
	"he": "hebrew",
	"fa": "persian",
	"uk": "ukrainian",
}

// SearchMovies searches cached movies ranked by exact priority order:
// 1. Title, 2. Genre, 3. Language, 4. Tags (TMDB keywords & display tags),
// 5. Cast, 6. Video quality, 7. Audio codecs.
func (s *Server) SearchMovies(c *gin.Context, params SearchMoviesParams) {
	ctx := c.Request.Context()
	query := ""
	if params.Q != nil {
		query = strings.TrimSpace(*params.Q)
	}

	limit := 50
	if params.Limit != nil && *params.Limit > 0 {
		limit = *params.Limit
		if limit > 100 {
			limit = 100
		}
	}

	rawMovies, err := s.db.ListSearchableMovies(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to load movies for search",
			Details: ptr(err.Error()),
		})
		return
	}

	if query == "" {
		suggestions := s.buildDefaultSuggestions(c, rawMovies)
		c.JSON(http.StatusOK, MovieSearchResponse{
			Results:     []SearchResultItem{},
			Suggestions: suggestions,
			Total:       0,
		})
		return
	}

	normQuery := strings.ToLower(query)

	type scoredMovie struct {
		summary MovieSummary
		score   int
		votes   int
	}
	type scoredSuggestion struct {
		text  string
		score int
	}

	matched := make([]scoredMovie, 0)
	suggestionBest := make(map[string]int)

	suggestionLabel := make(map[string]string)
	addSuggestionLabel := func(label string, score int) {
		label = strings.TrimSpace(label)
		if label == "" || score <= 0 {
			return
		}
		key := strings.ToLower(label)
		if prev, ok := suggestionBest[key]; !ok || score > prev {
			suggestionBest[key] = score
			suggestionLabel[key] = label
		}
	}

	for _, rm := range rawMovies {
		var details MovieDetails
		if err := json.Unmarshal([]byte(rm.DataJSON), &details); err != nil {
			continue
		}
		var meta struct {
			Keywords []string `json:"keywords"`
		}
		_ = json.Unmarshal([]byte(rm.DataJSON), &meta)

		bestScore := 0
		checkField := func(tierWeight int, value string, displayLabel string) {
			if value == "" {
				return
			}
			closeness := scoreFieldCloseness(normQuery, strings.ToLower(value))
			if closeness <= 0 {
				return
			}
			total := tierWeight + closeness
			if total > bestScore {
				bestScore = total
			}
			if displayLabel != "" {
				addSuggestionLabel(displayLabel, total)
			}
		}

		// 1. Title (priority 7)
		checkField(7_000_000, details.Title, details.Title)
		if details.OriginalTitle != nil && *details.OriginalTitle != "" {
			checkField(7_000_000, *details.OriginalTitle, details.Title)
		}

		// 2. Genre (priority 6)
		for _, g := range details.Genres {
			checkField(6_000_000, g.Name, g.Name)
		}

		// 3. Language (priority 5)
		if details.OriginalLanguage != nil && *details.OriginalLanguage != "" {
			langCode := strings.ToLower(strings.TrimSpace(*details.OriginalLanguage))
			if full, ok := isoLanguageNames[langCode]; ok {
				display := strings.ToUpper(full[:1]) + full[1:]
				checkField(5_000_000, full, display)
				checkField(5_000_000, langCode, display)
			} else {
				checkField(5_000_000, langCode, strings.ToUpper(langCode))
			}
		}
		for _, al := range rm.AudioLanguages {
			langCode := strings.ToLower(strings.TrimSpace(al))
			if full, ok := isoLanguageNames[langCode]; ok {
				display := strings.ToUpper(full[:1]) + full[1:]
				checkField(5_000_000, full, display)
				checkField(5_000_000, langCode, display)
			} else {
				checkField(5_000_000, langCode, strings.ToUpper(langCode))
			}
		}

		// 4. Tags: TMDB keywords + derived tags (priority 4)
		for _, kw := range meta.Keywords {
			checkField(4_000_000, kw, kw)
		}
		if details.Tags != nil {
			for _, tag := range *details.Tags {
				checkField(4_000_000, tag, tag)
			}
		}

		// 5. Cast (priority 3)
		for _, member := range details.Cast {
			checkField(3_000_000, member.Name, member.Name)
		}

		// 6. Video quality (priority 2)
		for _, vq := range rm.VideoQualities {
			checkField(2_000_000, vq, vq)
		}

		// 7. Audio codecs (priority 1)
		for _, ac := range rm.AudioCodecs {
			checkField(1_000_000, ac, ac)
		}

		if bestScore > 0 {
			votes := 0
			if details.VoteCount != nil {
				votes = *details.VoteCount
			}
			matched = append(matched, scoredMovie{
				summary: MovieSummary{
					Id:          details.Id,
					Title:       details.Title,
					Overview:    details.Overview,
					ReleaseDate: details.ReleaseDate,
					VoteAverage: details.VoteAverage,
					Images:      details.Images,
				},
				score: bestScore,
				votes: votes,
			})
		}
	}

	type unifiedResult struct {
		item  SearchResultItem
		title string
		score int
		votes int
	}
	unified := make([]unifiedResult, 0, len(matched))
	for _, m := range matched {
		var u SearchResultItem_Item
		if err := u.FromMovieSummary(m.summary); err != nil {
			continue
		}
		unified = append(unified, unifiedResult{
			item:  SearchResultItem{ItemType: SearchResultItemTypeMovie, Item: u},
			title: m.summary.Title,
			score: m.score,
			votes: m.votes,
		})
	}
	for _, sh := range s.searchShows(ctx, normQuery) {
		var u SearchResultItem_Item
		if err := u.FromShowSummary(sh.summary); err != nil {
			continue
		}
		unified = append(unified, unifiedResult{
			item:  SearchResultItem{ItemType: SearchResultItemTypeShow, Item: u},
			title: sh.summary.Name,
			score: sh.score,
			votes: 0,
		})
	}

	sort.Slice(unified, func(i, j int) bool {
		if unified[i].score != unified[j].score {
			return unified[i].score > unified[j].score
		}
		if unified[i].votes != unified[j].votes {
			return unified[i].votes > unified[j].votes
		}
		return unified[i].title < unified[j].title
	})

	total := len(unified)
	if len(unified) > limit {
		unified = unified[:limit]
	}

	results := make([]SearchResultItem, len(unified))
	for i, r := range unified {
		results[i] = r.item
	}

	rankedSuggestions := make([]scoredSuggestion, 0, len(suggestionBest))
	for key, score := range suggestionBest {
		rankedSuggestions = append(rankedSuggestions, scoredSuggestion{
			text:  suggestionLabel[key],
			score: score,
		})
	}
	sort.Slice(rankedSuggestions, func(i, j int) bool {
		if rankedSuggestions[i].score != rankedSuggestions[j].score {
			return rankedSuggestions[i].score > rankedSuggestions[j].score
		}
		return rankedSuggestions[i].text < rankedSuggestions[j].text
	})

	if len(rankedSuggestions) > maxSearchSuggestions {
		rankedSuggestions = rankedSuggestions[:maxSearchSuggestions]
	}
	suggestions := make([]string, len(rankedSuggestions))
	for i, sg := range rankedSuggestions {
		suggestions[i] = sg.text
	}

	c.JSON(http.StatusOK, MovieSearchResponse{
		Results:     results,
		Suggestions: suggestions,
		Total:       total,
	})
}

type scoredShowResult struct {
	summary ShowSummary
	score   int
}

func (s *Server) searchShows(ctx context.Context, normQuery string) []scoredShowResult {
	rawShows, err := s.db.ListSearchableShows(ctx)
	if err != nil || len(rawShows) == 0 {
		return nil
	}
	var matched []scoredShowResult
	for _, r := range rawShows {
		best := scoreFieldCloseness(normQuery, r.Name)
		if ovScore := scoreFieldCloseness(normQuery, r.Overview); ovScore > 0 {
			ovScore = max(1, ovScore-40)
			if ovScore > best {
				best = ovScore
			}
		}
		if best <= 0 {
			continue
		}
		va := float32(r.VoteAverage)
		matched = append(matched, scoredShowResult{
			summary: ShowSummary{
				Id:           r.ID,
				Name:         r.Name,
				Overview:     r.Overview,
				FirstAirDate: r.FirstAirDate,
				VoteAverage:  &va,
				Images:       parseImagesField(r.ImagesJSON),
			},
			score: best,
		})
	}
	return matched
}

func (s *Server) buildDefaultSuggestions(c *gin.Context, rawMovies []db.SearchableMovie) []string {
	seen := make(map[string]bool)
	suggestions := make([]string, 0, maxSearchSuggestions)

	addTitle := func(title string) {
		title = strings.TrimSpace(title)
		if title == "" {
			return
		}
		key := strings.ToLower(title)
		if seen[key] {
			return
		}
		seen[key] = true
		suggestions = append(suggestions, title)
	}

	if profile := GetCurrentProfile(c); profile != nil {
		if rec, err := recommendations.RecommendForProfile(c.Request.Context(), s.db, profile.ID, maxSearchSuggestions); err == nil && rec != nil {
			perm := rand.Perm(len(rec.Recommended))
			for _, idx := range perm {
				addTitle(rec.Recommended[idx].Title)
				if len(suggestions) >= maxSearchSuggestions {
					return suggestions
				}
			}
		}
	}

	// Fill remaining slots with randomized titles from the library
	if len(rawMovies) > 0 && len(suggestions) < maxSearchSuggestions {
		perm := rand.Perm(len(rawMovies))
		for _, idx := range perm {
			var partial struct {
				Title string `json:"title"`
			}
			if json.Unmarshal([]byte(rawMovies[idx].DataJSON), &partial) == nil {
				addTitle(partial.Title)
				if len(suggestions) >= maxSearchSuggestions {
					break
				}
			}
		}
	}

	return suggestions
}

// scoreFieldCloseness returns a closeness score in [0, 999999] for a lowercase query vs lowercase field.
func scoreFieldCloseness(query, field string) int {
	if query == "" || field == "" {
		return 0
	}
	if field == query {
		return 950_000
	}
	if strings.HasPrefix(field, query) {
		diff := len(field) - len(query)
		if diff > 50000 {
			diff = 50000
		}
		return 850_000 - diff
	}

	// Word boundary prefix match
	words := strings.FieldsFunc(field, func(r rune) bool {
		return r == ' ' || r == '-' || r == '_' || r == ':' || r == '/' || r == '.'
	})
	for idx, w := range words {
		if strings.HasPrefix(w, query) {
			return 750_000 - idx*1000 - (len(w) - len(query))
		}
	}

	if pos := strings.Index(field, query); pos >= 0 {
		return 650_000 - pos*100 - len(field)
	}

	// Multi-token match (all query words appear in field)
	qTokens := strings.Fields(query)
	if len(qTokens) > 1 {
		allMatch := true
		for _, tok := range qTokens {
			if !strings.Contains(field, tok) {
				allMatch = false
				break
			}
		}
		if allMatch {
			return 550_000 - len(field)
		}
	}

	// Fuzzy Levenshtein closeness for typos on queries >= 3 chars
	if len(query) >= 3 {
		maxDist := 1
		if len(query) >= 6 {
			maxDist = 2
		}
		// Check against full field and individual words
		bestDist := maxDist + 1
		if absInt(len(field)-len(query)) <= maxDist {
			if d := levenshtein(query, field); d <= maxDist && d < bestDist {
				bestDist = d
			}
		}
		for _, w := range words {
			if absInt(len(w)-len(query)) <= maxDist {
				if d := levenshtein(query, w); d <= maxDist && d < bestDist {
					bestDist = d
				}
			}
		}
		if bestDist <= maxDist {
			return 400_000 - bestDist*50_000 - len(field)
		}
	}

	return 0
}

// BackfillMissingKeywords populates TMDB keywords and original_language for movies
// cached before keyword syncing was added.
func (s *Server) BackfillMissingKeywords(ctx context.Context) {
	if s.tmdbClient == nil {
		return
	}
	rawMovies, err := s.db.ListSearchableMovies(ctx)
	if err != nil {
		return
	}
	for _, rm := range rawMovies {
		var rawMap map[string]interface{}
		if err := json.Unmarshal([]byte(rm.DataJSON), &rawMap); err != nil {
			continue
		}
		_, hasKeywords := rawMap["keywords"]
		_, hasLang := rawMap["original_language"]
		if hasKeywords && hasLang {
			continue
		}
		keywords, lang, err := s.tmdbClient.FetchMovieKeywordsAndLanguage(ctx, rm.ID)
		if err != nil {
			continue
		}
		if !hasKeywords {
			if keywords == nil {
				keywords = []string{}
			}
			rawMap["keywords"] = keywords
		}
		if !hasLang && lang != "" {
			rawMap["original_language"] = lang
		}
		_ = s.db.SaveMovie(ctx, rm.ID, rawMap)
		time.Sleep(50 * time.Millisecond)
	}
}

func absInt(x int) int {
	if x < 0 {
		return -x
	}
	return x
}

func levenshtein(a, b string) int {
	ra := []rune(a)
	rb := []rune(b)
	if len(ra) == 0 {
		return len(rb)
	}
	if len(rb) == 0 {
		return len(ra)
	}
	prev := make([]int, len(rb)+1)
	curr := make([]int, len(rb)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ra); i++ {
		curr[0] = i
		for j := 1; j <= len(rb); j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			del := prev[j] + 1
			ins := curr[j-1] + 1
			sub := prev[j-1] + cost
			m := del
			if ins < m {
				m = ins
			}
			if sub < m {
				m = sub
			}
			curr[j] = m
		}
		prev, curr = curr, prev
	}
	return prev[len(rb)]
}
