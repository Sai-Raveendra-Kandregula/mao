package recommendations

import (
	"testing"
	"time"

	"mao/internal/db"
)

func TestComputeRecommendations_ProfileIsolation(t *testing.T) {
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	movies := []db.MovieRecommendationRow{
		{ID: 1, Title: "Watched Sci-Fi", Genres: []string{"Science Fiction", "Action"}, Directors: []string{"Director A"}, ReleaseDate: "2020-01-01", VoteAverage: 8.0},
		{ID: 2, Title: "Unwatched Sci-Fi", Genres: []string{"Science Fiction", "Action"}, Directors: []string{"Director A"}, ReleaseDate: "2021-01-01", VoteAverage: 7.5},
		{ID: 3, Title: "Watched Romance", Genres: []string{"Romance", "Drama"}, Directors: []string{"Director B"}, ReleaseDate: "2019-01-01", VoteAverage: 8.2},
		{ID: 4, Title: "Unwatched Romance", Genres: []string{"Romance", "Drama"}, Directors: []string{"Director B"}, ReleaseDate: "2022-01-01", VoteAverage: 7.8},
	}

	// Profile A watches Sci-Fi
	statsA := []db.ProfileMovieWatchStat{
		{MovieID: 1, WatchCount: 3, CompletedCount: 3, MaxProgressRatio: 1.0, LastWatchedAt: now.Add(-20 * 24 * time.Hour)},
	}
	resA := ComputeRecommendations(movies, statsA, 7, 10, now)
	if len(resA.Recommended) == 0 || resA.Recommended[0].ID != 2 {
		t.Fatalf("expected Profile A top recommendation to be Unwatched Sci-Fi (ID 2), got %+v", resA.Recommended)
	}
	if len(resA.WatchAgain) != 1 || resA.WatchAgain[0].ID != 1 {
		t.Fatalf("expected Profile A WatchAgain to contain ID 1, got %+v", resA.WatchAgain)
	}

	// Profile B watches Romance (completely isolated from Profile A)
	statsB := []db.ProfileMovieWatchStat{
		{MovieID: 3, WatchCount: 2, CompletedCount: 2, MaxProgressRatio: 1.0, LastWatchedAt: now.Add(-15 * 24 * time.Hour)},
	}
	resB := ComputeRecommendations(movies, statsB, 7, 10, now)
	if len(resB.Recommended) == 0 || resB.Recommended[0].ID != 4 {
		t.Fatalf("expected Profile B top recommendation to be Unwatched Romance (ID 4), got %+v", resB.Recommended)
	}
	if len(resB.WatchAgain) != 1 || resB.WatchAgain[0].ID != 3 {
		t.Fatalf("expected Profile B WatchAgain to contain ID 3, got %+v", resB.WatchAgain)
	}
}

func TestComputeRecommendations_WatchAgainCooldown(t *testing.T) {
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	movies := []db.MovieRecommendationRow{
		{ID: 1, Title: "Finished Yesterday", Genres: []string{"Action"}, VoteAverage: 8.0},
		{ID: 2, Title: "Finished Last Month", Genres: []string{"Action"}, VoteAverage: 8.0},
	}
	stats := []db.ProfileMovieWatchStat{
		{MovieID: 1, WatchCount: 1, CompletedCount: 1, MaxProgressRatio: 1.0, LastWatchedAt: now.Add(-24 * time.Hour)},
		{MovieID: 2, WatchCount: 2, CompletedCount: 2, MaxProgressRatio: 1.0, LastWatchedAt: now.Add(-30 * 24 * time.Hour)},
	}

	res := ComputeRecommendations(movies, stats, 7, 10, now)
	if len(res.WatchAgain) != 1 || res.WatchAgain[0].ID != 2 {
		t.Fatalf("expected only ID 2 in WatchAgain with 7-day cooldown, got %+v", res.WatchAgain)
	}

	// With cooldown 0, both appear
	resNoCooldown := ComputeRecommendations(movies, stats, 0, 10, now)
	if len(resNoCooldown.WatchAgain) != 2 {
		t.Fatalf("expected 2 titles in WatchAgain with 0 cooldown, got %d", len(resNoCooldown.WatchAgain))
	}
}

func TestComputeRecommendations_ColdStart(t *testing.T) {
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, time.UTC)
	movies := []db.MovieRecommendationRow{
		{ID: 1, Title: "Lower Rated", VoteAverage: 6.0},
		{ID: 2, Title: "Higher Rated", VoteAverage: 8.9},
	}

	res := ComputeRecommendations(movies, nil, 7, 10, now)
	if len(res.Recommended) != 2 || res.Recommended[0].ID != 2 {
		t.Fatalf("expected cold-start to rank Higher Rated first, got %+v", res.Recommended)
	}
	if len(res.WatchAgain) != 0 {
		t.Fatalf("expected empty WatchAgain on cold-start, got %+v", res.WatchAgain)
	}
}
