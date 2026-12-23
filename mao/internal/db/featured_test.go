package db

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
)

func TestListFeaturedMoviesDailyRefresh(t *testing.T) {
	database, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	ctx := context.Background()
	lib, err := database.CreateLibrary(ctx, "Movies", "/movies")
	if err != nil {
		t.Fatal(err)
	}

	// 12 movies with full artwork (backdrop + logo) and 2 fallback movies without artwork
	for i := 1; i <= 14; i++ {
		id := 100 + i
		imgs := map[string]any{}
		if i <= 12 {
			imgs["backdrop_url"] = fmt.Sprintf("/images/b%d.jpg", id)
			imgs["logo_url"] = fmt.Sprintf("/images/l%d.png", id)
		}
		if err := database.SaveMovie(ctx, id, map[string]any{
			"id":           id,
			"title":        fmt.Sprintf("Movie %d", id),
			"overview":     "Overview",
			"vote_average": 7.0 + float64(i)*0.1,
			"images":       imgs,
		}); err != nil {
			t.Fatal(err)
		}
		if err := database.UpsertMediaFile(ctx, &MediaFile{
			LibraryID:   lib.ID,
			FilePath:    fmt.Sprintf("/movies/m%d.mkv", id),
			FileName:    fmt.Sprintf("m%d.mkv", id),
			Extension:   ".mkv",
			MovieID:     &id,
			MatchStatus: "matched",
		}); err != nil {
			t.Fatal(err)
		}
	}

	extractIDs := func(raws [][]byte) []int {
		ids := make([]int, 0, len(raws))
		for _, r := range raws {
			var m struct {
				ID int `json:"id"`
			}
			if err := json.Unmarshal(r, &m); err != nil {
				t.Fatal(err)
			}
			ids = append(ids, m.ID)
		}
		return ids
	}

	day1A, err := database.ListFeaturedMoviesRawWithSeed(ctx, 8, "2026-12-23")
	if err != nil {
		t.Fatal(err)
	}
	day1B, err := database.ListFeaturedMoviesRawWithSeed(ctx, 8, "2026-12-23")
	if err != nil {
		t.Fatal(err)
	}
	day2, err := database.ListFeaturedMoviesRawWithSeed(ctx, 8, "2026-12-24")
	if err != nil {
		t.Fatal(err)
	}

	ids1A := extractIDs(day1A)
	ids1B := extractIDs(day1B)
	ids2 := extractIDs(day2)

	if len(ids1A) != 8 || len(ids2) != 8 {
		t.Fatalf("expected 8 featured movies, got %d and %d", len(ids1A), len(ids2))
	}

	// Same day must be deterministic
	for i := range ids1A {
		if ids1A[i] != ids1B[i] {
			t.Fatalf("expected deterministic order for same day: %v vs %v", ids1A, ids1B)
		}
	}

	// All 8 must come from the 12 full-artwork movies (tier 0: IDs 101..112)
	for _, id := range ids1A {
		if id > 112 {
			t.Fatalf("expected tier 0 artwork movie, got fallback ID %d", id)
		}
	}

	// Different day must produce a refreshed order/selection
	same := true
	for i := range ids1A {
		if ids1A[i] != ids2[i] {
			same = false
			break
		}
	}
	if same {
		t.Fatalf("expected different featured list across days, got identical %v", ids1A)
	}
}
