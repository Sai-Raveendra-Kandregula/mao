package recommendations

import (
	"context"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	"gonum.org/v1/gonum/mat"
	"mao/internal/db"
)

// RecommendationResult holds profile-scoped recommendation lists.
type RecommendationResult struct {
	Recommended []db.MovieRecommendationRow
	WatchAgain  []db.MovieRecommendationRow
}

const (
	weightGenre      = 3.0
	weightKeyword    = 2.0
	weightDirector   = 2.0
	weightCast       = 1.5
	weightCollection = 1.5
	weightDecade     = 0.5
	recencyHalfLife  = 60.0

	reactionWeightDislike = -1.5
	reactionWeightLike    = 1.5
	reactionWeightLove    = 3.0
)

// RecommendForProfile computes personalized unwatched recommendations and Watch Again
// suggestions from the given profile's watch_history and movie reactions.
func RecommendForProfile(ctx context.Context, database *db.DB, profileID int, limit int) (*RecommendationResult, error) {
	movies, err := database.ListMoviesForRecommendation(ctx)
	if err != nil {
		return nil, err
	}
	stats, err := database.ListProfileWatchStats(ctx, profileID)
	if err != nil {
		return nil, err
	}
	reactions, err := database.ListProfileMovieReactions(ctx, profileID)
	if err != nil {
		return nil, err
	}
	cooldownDays := database.GetWatchAgainCooldownDays(ctx)
	return ComputeRecommendations(movies, stats, reactions, cooldownDays, limit, time.Now().UTC()), nil
}

// RecommendSimilarMovies returns movies similar to targetMovieID, excluding disliked titles
// for the given profile.
func RecommendSimilarMovies(ctx context.Context, database *db.DB, profileID int, targetMovieID int, limit int) ([]db.MovieRecommendationRow, error) {
	movies, err := database.ListMoviesForRecommendation(ctx)
	if err != nil {
		return nil, err
	}
	reactions, err := database.ListProfileMovieReactions(ctx, profileID)
	if err != nil {
		return nil, err
	}
	return ComputeSimilarMovies(movies, reactions, targetMovieID, limit), nil
}

type scoredMovie struct {
	movie db.MovieRecommendationRow
	score float64
}

func sortScoredMovies(items []scoredMovie) {
	sort.SliceStable(items, func(i, j int) bool {
		if math.Abs(items[i].score-items[j].score) > 1e-9 {
			return items[i].score > items[j].score
		}
		if items[i].movie.VoteAverage != items[j].movie.VoteAverage {
			return items[i].movie.VoteAverage > items[j].movie.VoteAverage
		}
		return items[i].movie.ID > items[j].movie.ID
	})
}

func buildMovieFeatureVectors(movies []db.MovieRecommendationRow) (int, []*mat.VecDense) {
	featureIdx := make(map[string]int)
	addFeature := func(key string) int {
		if idx, ok := featureIdx[key]; ok {
			return idx
		}
		idx := len(featureIdx)
		featureIdx[key] = idx
		return idx
	}

	type weightedFeat struct {
		idx    int
		weight float64
	}
	movieFeatures := make([][]weightedFeat, len(movies))
	for i, m := range movies {
		var feats []weightedFeat
		for _, g := range m.Genres {
			if norm := strings.TrimSpace(strings.ToLower(g)); norm != "" {
				feats = append(feats, weightedFeat{idx: addFeature("genre:" + norm), weight: weightGenre})
			}
		}
		for _, kw := range m.Keywords {
			if norm := strings.TrimSpace(strings.ToLower(kw)); norm != "" {
				feats = append(feats, weightedFeat{idx: addFeature("keyword:" + norm), weight: weightKeyword})
			}
		}
		for _, d := range m.Directors {
			if norm := strings.TrimSpace(strings.ToLower(d)); norm != "" {
				feats = append(feats, weightedFeat{idx: addFeature("director:" + norm), weight: weightDirector})
			}
		}
		for _, c := range m.TopCast {
			if norm := strings.TrimSpace(strings.ToLower(c)); norm != "" {
				feats = append(feats, weightedFeat{idx: addFeature("cast:" + norm), weight: weightCast})
			}
		}
		if m.CollectionID != nil && *m.CollectionID > 0 {
			feats = append(feats, weightedFeat{idx: addFeature("collection:" + strconv.Itoa(*m.CollectionID)), weight: weightCollection})
		}
		if len(m.ReleaseDate) >= 4 {
			if yr, err := strconv.Atoi(m.ReleaseDate[:4]); err == nil && yr > 1800 {
				decade := (yr / 10) * 10
				feats = append(feats, weightedFeat{idx: addFeature("decade:" + strconv.Itoa(decade)), weight: weightDecade})
			}
		}
		movieFeatures[i] = feats
	}

	dim := len(featureIdx)
	movieVecs := make([]*mat.VecDense, len(movies))
	if dim > 0 {
		for i, feats := range movieFeatures {
			v := mat.NewVecDense(dim, nil)
			for _, f := range feats {
				v.SetVec(f.idx, v.AtVec(f.idx)+f.weight)
			}
			if norm := mat.Norm(v, 2); norm > 0 {
				v.ScaleVec(1.0/norm, v)
			}
			movieVecs[i] = v
		}
	}
	return dim, movieVecs
}

// ComputeRecommendations builds movie feature vectors with Gonum and ranks
// unwatched recommendations and Watch Again candidates for a single profile.
func ComputeRecommendations(
	movies []db.MovieRecommendationRow,
	stats []db.ProfileMovieWatchStat,
	reactions map[int]string,
	cooldownDays int,
	limit int,
	now time.Time,
) *RecommendationResult {
	if limit <= 0 {
		limit = 15
	}
	if len(movies) == 0 {
		return &RecommendationResult{}
	}

	dim, movieVecs := buildMovieFeatureVectors(movies)

	statsByMovie := make(map[int]db.ProfileMovieWatchStat, len(stats))
	for _, s := range stats {
		statsByMovie[s.MovieID] = s
	}

	var profileVec *mat.VecDense
	hasProfileTaste := false
	if dim > 0 {
		profileVec = mat.NewVecDense(dim, nil)
		for i, m := range movies {
			reaction := reactions[m.ID]
			s, watched := statsByMovie[m.ID]
			if !watched && reaction == "" {
				continue
			}

			weight := 0.0
			if reaction == db.ReactionDislike {
				// Disliked titles push their features down regardless of watch completion.
				weight = reactionWeightDislike
			} else {
				if watched {
					completionFactor := 0.2 + 0.6*math.Max(0, math.Min(1.0, s.MaxProgressRatio))
					if s.CompletedCount > 0 {
						completionFactor = 1.0
					}
					freqBoost := 1.0 + math.Log1p(float64(s.WatchCount))
					days := 0.0
					if !s.LastWatchedAt.IsZero() {
						days = math.Max(0, now.Sub(s.LastWatchedAt).Hours()/24.0)
					}
					recencyDecay := math.Exp(-days / recencyHalfLife)
					weight += completionFactor * freqBoost * recencyDecay
				}
				switch reaction {
				case db.ReactionLike:
					weight += reactionWeightLike
				case db.ReactionLove:
					weight += reactionWeightLove
				}
			}
			if weight != 0 {
				profileVec.AddScaledVec(profileVec, weight, movieVecs[i])
			}
		}
		if norm := mat.Norm(profileVec, 2); norm > 0 {
			profileVec.ScaleVec(1.0/norm, profileVec)
			hasProfileTaste = true
		}
	}

	var recCandidates []scoredMovie
	var watchAgainCandidates []scoredMovie
	cooldown := time.Duration(cooldownDays) * 24 * time.Hour

	for i, m := range movies {
		reaction := reactions[m.ID]
		if reaction == db.ReactionDislike {
			continue
		}

		s, watched := statsByMovie[m.ID]
		sim := 0.0
		if hasProfileTaste && dim > 0 {
			sim = mat.Dot(profileVec, movieVecs[i])
		}

		// Unwatched (or not completed & not actively in-progress) -> Recommended for You
		if !watched || (s.CompletedCount == 0 && !s.IsInProgress) {
			score := m.VoteAverage / 10.0
			if hasProfileTaste {
				score = sim + 0.05*(m.VoteAverage/10.0)
			}
			recCandidates = append(recCandidates, scoredMovie{movie: m, score: score})
		}

		// Completed at least once & not currently in-progress -> Watch Again
		if watched && s.CompletedCount > 0 && !s.IsInProgress {
			if cooldownDays > 0 && !s.LastWatchedAt.IsZero() && now.Sub(s.LastWatchedAt) < cooldown {
				continue
			}
			days := 30.0
			if !s.LastWatchedAt.IsZero() {
				days = math.Max(0, now.Sub(s.LastWatchedAt).Hours()/24.0)
			}
			recencyFactor := math.Min(1.0, days/30.0)
			reactionBonus := 0.0
			if reaction == db.ReactionLike {
				reactionBonus = 0.15
			} else if reaction == db.ReactionLove {
				reactionBonus = 0.30
			}
			score := 0.4*math.Log1p(float64(s.CompletedCount)) + 0.4*sim + 0.2*recencyFactor + reactionBonus
			watchAgainCandidates = append(watchAgainCandidates, scoredMovie{movie: m, score: score})
		}
	}

	sortScoredMovies(recCandidates)
	sortScoredMovies(watchAgainCandidates)

	res := &RecommendationResult{}
	for i := 0; i < len(recCandidates) && i < limit; i++ {
		res.Recommended = append(res.Recommended, recCandidates[i].movie)
	}
	for i := 0; i < len(watchAgainCandidates) && i < limit; i++ {
		res.WatchAgain = append(res.WatchAgain, watchAgainCandidates[i].movie)
	}
	return res
}

// ComputeSimilarMovies ranks movies by cosine similarity to targetMovieID,
// excluding targetMovieID itself, disliked titles, and zero-overlap candidates.
func ComputeSimilarMovies(
	movies []db.MovieRecommendationRow,
	reactions map[int]string,
	targetMovieID int,
	limit int,
) []db.MovieRecommendationRow {
	if limit <= 0 {
		limit = 12
	}
	if len(movies) == 0 {
		return nil
	}

	dim, movieVecs := buildMovieFeatureVectors(movies)
	targetIdx := -1
	for i, m := range movies {
		if m.ID == targetMovieID {
			targetIdx = i
			break
		}
	}

	var targetCollectionID int
	if targetIdx >= 0 && movies[targetIdx].CollectionID != nil {
		targetCollectionID = *movies[targetIdx].CollectionID
	}

	var candidates []scoredMovie
	for i, m := range movies {
		if m.ID == targetMovieID {
			continue
		}
		if reactions[m.ID] == db.ReactionDislike {
			continue
		}

		score := m.VoteAverage / 10.0
		if targetIdx >= 0 && dim > 0 {
			sim := mat.Dot(movieVecs[targetIdx], movieVecs[i])
			sameCollection := targetCollectionID > 0 && m.CollectionID != nil && *m.CollectionID == targetCollectionID
			if sim <= 0 && !sameCollection {
				continue
			}
			score = sim
			if sameCollection {
				score += 0.35
			}
		}
		candidates = append(candidates, scoredMovie{movie: m, score: score})
	}

	sortScoredMovies(candidates)
	out := make([]db.MovieRecommendationRow, 0, min(limit, len(candidates)))
	for i := 0; i < len(candidates) && i < limit; i++ {
		out = append(out, candidates[i].movie)
	}
	return out
}
