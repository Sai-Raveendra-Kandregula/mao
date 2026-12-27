package api

import (
	"context"
	"encoding/json"
	"log"
	"math/rand"
	"net/http"
	"sort"
	"time"

	"github.com/gin-gonic/gin"

	"mao/internal/db"
	"mao/internal/recommendations"
)

const homeSectionLimit = 25
const homeRecsCacheTTL = 60 * time.Second

func buildMovieSummaryFast(id int, title, overview, releaseDate string, voteAverage float64, imagesJSON string) MovieSummary {
	var img MovieImages
	if imagesJSON != "" {
		if err := json.Unmarshal([]byte(imagesJSON), &img); err != nil {
			log.Printf("Warning: invalid images JSON for movie %d: %v", id, err)
		}
	}
	if img.PosterThumbUrl == nil && img.PosterUrl != nil {
		img.PosterThumbUrl = img.PosterUrl
	}
	return MovieSummary{
		Id:          id,
		Title:       title,
		Overview:    overview,
		ReleaseDate: releaseDate,
		VoteAverage: ptr(float32(voteAverage)),
		Images:      img,
	}
}

func (s *Server) getCachedRecommendations(ctx context.Context, profileID, limit int) (*recommendations.RecommendationResult, error) {
	now := time.Now()
	s.recsCacheMu.RLock()
	if s.recsCache != nil {
		if entry, ok := s.recsCache[profileID]; ok && now.Before(entry.expiresAt) {
			s.recsCacheMu.RUnlock()
			return entry.result, nil
		}
	}
	s.recsCacheMu.RUnlock()

	rec, err := recommendations.RecommendForProfile(ctx, s.db, profileID, limit)
	if err != nil {
		return nil, err
	}
	s.recsCacheMu.Lock()
	if s.recsCache == nil {
		s.recsCache = make(map[int]cachedRecs)
	}
	for pid, entry := range s.recsCache {
		if now.After(entry.expiresAt) {
			delete(s.recsCache, pid)
		}
	}
	s.recsCache[profileID] = cachedRecs{
		result:    rec,
		expiresAt: now.Add(homeRecsCacheTTL),
	}
	s.recsCacheMu.Unlock()
	return rec, nil
}

func (s *Server) invalidateRecsCache(profileID int) {
	s.recsCacheMu.Lock()
	delete(s.recsCache, profileID)
	s.recsCacheMu.Unlock()
}

func movieSummariesToSectionItems(movies []MovieSummary) []HomeSection_Items_Item {
	items := make([]HomeSection_Items_Item, 0, len(movies))
	for _, m := range movies {
		var item HomeSection_Items_Item
		if err := item.FromMovieSummary(m); err == nil {
			items = append(items, item)
		}
	}
	return items
}

func showSummariesToSectionItems(shows []ShowSummary) []HomeSection_Items_Item {
	items := make([]HomeSection_Items_Item, 0, len(shows))
	for _, s := range shows {
		var item HomeSection_Items_Item
		if err := item.FromShowSummary(s); err == nil {
			items = append(items, item)
		}
	}
	return items
}

func collectionsToSectionItems(cols []CollectionSummary) []HomeSection_Items_Item {
	items := make([]HomeSection_Items_Item, 0, len(cols))
	for _, c := range cols {
		var item HomeSection_Items_Item
		if err := item.FromCollectionSummary(c); err == nil {
			items = append(items, item)
		}
	}
	return items
}

func genresToSectionItems(genres []string) []HomeSection_Items_Item {
	items := make([]HomeSection_Items_Item, 0, len(genres))
	for _, g := range genres {
		var item HomeSection_Items_Item
		if err := item.FromHomeSectionItems3(g); err == nil {
			items = append(items, item)
		}
	}
	return items
}

// GetHome returns featured spotlight titles and all ordered home sections in one response.
// (GET /api/home)
func (s *Server) GetHome(c *gin.Context) {
	ctx := c.Request.Context()

	featured, err := s.buildFeaturedMovies(ctx, 8)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to load home featured movies",
			Details: ptr(err.Error()),
		})
		return
	}

	sections := make(map[string]HomeSection)
	profile := GetCurrentProfile(c)

	// Load shows once and batch-fetch next-up episodes in a single query
	showRows, _ := s.db.ListShows(ctx)
	showByID := make(map[int]db.ShowSummaryRow, len(showRows))
	allShowIDs := make([]int, 0, len(showRows))
	for _, r := range showRows {
		showByID[r.ID] = r
		allShowIDs = append(allShowIDs, r.ID)
	}
	var nextUpMap map[int]*db.ShowNextUp
	if profile != nil && len(allShowIDs) > 0 {
		if m, err := s.db.BatchGetShowNextUpEpisodes(ctx, profile.ID, allShowIDs); err == nil {
			nextUpMap = m
		}
	}

	// 0. Continue Watching (profile-scoped)
	if profile != nil {
		// 0. Continue Watching (mixed movies + TV shows sorted by updated_at DESC)
		type cwEntry struct {
			item      HomeSection_Items_Item
			updatedAt time.Time
		}
		var cwEntries []cwEntry
		if progressRows, err := s.db.ListProfileWatchProgress(ctx, profile.ID, homeSectionLimit); err == nil {
			for _, pr := range progressRows {
				if pr.Completed || pr.PositionSeconds <= 0 {
					continue
				}
				summary := buildMovieSummaryFast(pr.MovieID, pr.Title, pr.Overview, pr.ReleaseDate, pr.VoteAverage, pr.ImagesJSON)
				summary.WatchProgress = &WatchProgressItem{
					MovieId:         pr.MovieID,
					MediaFileId:     pr.MediaFileID,
					AudioTrackId:    pr.AudioTrackID,
					SubtitleTrackId: pr.SubtitleTrackID,
					PositionSeconds: pr.PositionSeconds,
					DurationSeconds: pr.DurationSeconds,
					Completed:       pr.Completed,
					UpdatedAt:       pr.UpdatedAt.UTC().Format(time.RFC3339),
				}
				var item HomeSection_Items_Item
				if err := item.FromMovieSummary(summary); err == nil {
					cwEntries = append(cwEntries, cwEntry{item: item, updatedAt: pr.UpdatedAt})
				}
			}
		}
		if showIDs, err := s.db.ListContinueWatchingShowIDs(ctx, profile.ID, homeSectionLimit); err == nil && len(showIDs) > 0 {
			for _, showID := range showIDs {
				r, ok := showByID[showID]
				if !ok {
					continue
				}
				nu := nextUpMap[showID]
				if nu == nil {
					continue
				}
				va := float32(r.VoteAverage)
				summary := ShowSummary{
					Id:           r.ID,
					Name:         r.Name,
					Overview:     r.Overview,
					FirstAirDate: r.FirstAirDate,
					VoteAverage:  &va,
					Images:       parseImagesField(r.ImagesJSON),
					NextUp:       toShowNextUp(nu),
				}
				var item HomeSection_Items_Item
				if err := item.FromShowSummary(summary); err == nil {
					ts := time.Time{}
					if nu.UpdatedAt != nil {
						ts = *nu.UpdatedAt
					}
					cwEntries = append(cwEntries, cwEntry{item: item, updatedAt: ts})
				}
			}
		}
		if len(cwEntries) > 0 {
			sort.Slice(cwEntries, func(i, j int) bool {
				return cwEntries[i].updatedAt.After(cwEntries[j].updatedAt)
			})
			if len(cwEntries) > homeSectionLimit {
				cwEntries = cwEntries[:homeSectionLimit]
			}
			cwItems := make([]HomeSection_Items_Item, len(cwEntries))
			for i, e := range cwEntries {
				cwItems[i] = e.item
			}
			sections["Continue Watching"] = HomeSection{
				Order:    0,
				HasMore:  false,
				ItemType: HomeSectionItemTypeTitle,
				Items:    cwItems,
			}
		}

		// 1. Watchlist
		if wlRows, err := s.db.ListWatchlistMovies(ctx, profile.ID, homeSectionLimit, 0); err == nil && len(wlRows) > 0 {
			wlMovies := make([]MovieSummary, 0, len(wlRows))
			for _, r := range wlRows {
				wlMovies = append(wlMovies, buildMovieSummaryFast(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
			}
			sections["Watchlist"] = HomeSection{
				Order:    1,
				HasMore:  false,
				ItemType: HomeSectionItemTypeTitle,
				Items:    movieSummariesToSectionItems(wlMovies),
			}
		}

		// 2 & 3. Recommended for You & Watch Again (cached per profile)
		if rec, err := s.getCachedRecommendations(ctx, profile.ID, 15); err == nil && rec != nil {
			if len(rec.Recommended) > 0 {
				recMovies := make([]MovieSummary, 0, len(rec.Recommended))
				for _, r := range rec.Recommended {
					recMovies = append(recMovies, buildMovieSummaryFast(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
				}
				sections["Recommended for You"] = HomeSection{
					Order:    2,
					HasMore:  false,
					ItemType: HomeSectionItemTypeTitle,
					Items:    movieSummariesToSectionItems(recMovies),
				}
			}
			if len(rec.WatchAgain) > 0 {
				waMovies := make([]MovieSummary, 0, len(rec.WatchAgain))
				for _, r := range rec.WatchAgain {
					waMovies = append(waMovies, buildMovieSummaryFast(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
				}
				sections["Watch Again"] = HomeSection{
					Order:    3,
					HasMore:  false,
					ItemType: HomeSectionItemTypeTitle,
					Items:    movieSummariesToSectionItems(waMovies),
				}
			}
		}
	}

	totalMovies := -1
	getTotalMovies := func() int {
		if totalMovies < 0 {
			totalMovies, _ = s.db.CountMoviesFiltered(ctx, db.MovieFilterParams{})
		}
		return totalMovies
	}

	addSortedMovieSection := func(title, sortKey string, order int) {
		rows, err := s.db.ListMoviesFiltered(ctx, db.MovieFilterParams{
			Sort:  sortKey,
			Limit: homeSectionLimit,
		})
		if err != nil || len(rows) == 0 {
			return
		}
		movies := make([]MovieSummary, 0, len(rows))
		for _, r := range rows {
			movies = append(movies, buildMovieSummaryFast(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
		}
		hasMore := false
		if len(rows) == homeSectionLimit {
			hasMore = getTotalMovies() > homeSectionLimit
		}
		sections[title] = HomeSection{
			Order:    order,
			HasMore:  hasMore,
			ItemType: HomeSectionItemTypeTitle,
			SortKey:  ptr(sortKey),
			Items:    movieSummariesToSectionItems(movies),
		}
	}

	// 4, 5, 6. Standard sorted title sections
	addSortedMovieSection("Recently Added", "recently_added", 4)
	addSortedMovieSection("Top Rated", "rating", 5)
	addSortedMovieSection("Recently Released", "recently_released", 6)

	// 6. Collections (randomized up to 25)
	includeSingle := s.db.GetShowSingleItemCollections(ctx)
	if cols, err := s.db.ListCollections(ctx, includeSingle); err == nil && len(cols) > 0 {
		hasMoreCols := len(cols) > homeSectionLimit
		perm := rand.Perm(len(cols))
		limit := len(cols)
		if limit > homeSectionLimit {
			limit = homeSectionLimit
		}
		colSummaries := make([]CollectionSummary, 0, limit)
		for _, idx := range perm[:limit] {
			colSummaries = append(colSummaries, toCollectionSummary(cols[idx]))
		}
		sections["Collections"] = HomeSection{
			Order:    7,
			HasMore:  hasMoreCols,
			ItemType: HomeSectionItemTypeCollection,
			Items:    collectionsToSectionItems(colSummaries),
		}
	}

	// 8. Genres
	if genres, err := s.db.ListGenres(ctx); err == nil && len(genres) > 0 {
		sections["Genres"] = HomeSection{
			Order:    8,
			HasMore:  false,
			ItemType: HomeSectionItemTypeGenre,
			Items:    genresToSectionItems(genres),
		}
	}

	// 9. TV Shows
	if len(showRows) > 0 {
		shows := make([]ShowSummary, 0, len(showRows))
		for _, r := range showRows {
			var nextUp *ShowNextUp
			if nu := nextUpMap[r.ID]; nu != nil {
				nextUp = toShowNextUp(nu)
			}
			va := float32(r.VoteAverage)
			shows = append(shows, ShowSummary{
				Id:           r.ID,
				Name:         r.Name,
				Overview:     r.Overview,
				FirstAirDate: r.FirstAirDate,
				VoteAverage:  &va,
				Images:       parseImagesField(r.ImagesJSON),
				NextUp:       nextUp,
			})
		}
		sections["TV Shows"] = HomeSection{
			Order:    3,
			HasMore:  false,
			ItemType: HomeSectionItemTypeShow,
			Items:    showSummariesToSectionItems(shows),
		}
	}

	c.JSON(http.StatusOK, HomeResponse{
		Featured: featured,
		Sections: sections,
	})
}
