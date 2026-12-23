package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
	"mao/internal/media"
)

func TestGetHomeFullSectionsAndReactions(t *testing.T) {
	gin.SetMode(gin.TestMode)
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	ctx := context.Background()
	user, prof, err := database.CreateAdminSetup(ctx, "admin", "secret123", "Admin", "#fff", nil)
	if err != nil {
		t.Fatal(err)
	}
	tok := "home-tok"
	if err := database.CreateSession(ctx, tok, user.ID, &prof.ID, "dev", "web", "127.0.0.1", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	lib, err := database.CreateLibrary(ctx, "Movies", t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	// Seed movies with genres, collections, watch progress (in-progress + completed), watchlist, and reactions
	for _, m := range []struct {
		id    int
		title string
		vote  float64
	}{
		{10, "Dune", 8.2},
		{11, "Arrival", 8.0},
		{12, "Blade Runner 2049", 8.1},
	} {
		_ = database.SaveMovie(ctx, m.id, map[string]any{
			"id":                m.id,
			"title":             m.title,
			"overview":          "Overview",
			"release_date":      "2021-10-01",
			"vote_average":      m.vote,
			"original_language": "en",
			"keywords":          []string{"space", "sci-fi"},
			"genres":            []map[string]any{{"id": 878, "name": "Science Fiction"}},
			"images":            map[string]any{"poster_url": "/images/p.jpg"},
		})
		_ = database.UpsertMediaFile(ctx, &db.MediaFile{
			LibraryID:   lib.ID,
			FilePath:    "/movies/" + m.title + ".mkv",
			FileName:    m.title + ".mkv",
			Extension:   ".mkv",
			MovieID:     &m.id,
			MatchStatus: "matched",
		})
	}

	// Watch progress: movie 10 in-progress, movie 11 completed, movie 12 in watchlist
	_ = database.SaveWatchProgress(ctx, prof.ID, 10, nil, nil, nil, 600, 3600, false)
	_ = database.SaveWatchProgress(ctx, prof.ID, 11, nil, nil, nil, 3600, 3600, true)
	_ = database.AddToWatchlist(ctx, prof.ID, "title", 12)

	// DB Reactions branches
	if db.IsValidMovieReaction("invalid") || !db.IsValidMovieReaction(db.ReactionLove) {
		t.Fatalf("IsValidMovieReaction failed")
	}
	if err := database.SetProfileMovieReaction(ctx, prof.ID, 10, "invalid"); err == nil {
		t.Fatalf("expected error for invalid reaction")
	}
	if r, err := database.GetProfileMovieReaction(ctx, prof.ID, 10); err != nil || r != "" {
		t.Fatalf("expected empty reaction, got %q %v", r, err)
	}
	if err := database.SetProfileMovieReaction(ctx, prof.ID, 11, db.ReactionLove); err != nil {
		t.Fatal(err)
	}
	if r, err := database.GetProfileMovieReaction(ctx, prof.ID, 11); err != nil || r != db.ReactionLove {
		t.Fatalf("expected love reaction, got %q %v", r, err)
	}
	if allR, err := database.ListProfileMovieReactions(ctx, prof.ID); err != nil || allR[11] != db.ReactionLove {
		t.Fatalf("ListProfileMovieReactions failed: %v %+v", err, allR)
	}

	mediaDir := t.TempDir()
	store, err := media.NewStorage(mediaDir)
	if err != nil {
		t.Fatal(err)
	}
	srv := NewServer(database, store, nil)
	r, err := SetupRouter(srv, mediaDir)
	if err != nil {
		t.Fatal(err)
	}

	// GET /api/home returns all sections
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/home", nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("GET /api/home failed: %d %s", w.Code, w.Body.String())
	}
	var homeResp HomeResponse
	if err := json.Unmarshal(w.Body.Bytes(), &homeResp); err != nil {
		t.Fatal(err)
	}
	if _, ok := homeResp.Sections["Continue Watching"]; !ok {
		t.Fatalf("expected Continue Watching section, got keys: %+v", homeResp.Sections)
	}
	if _, ok := homeResp.Sections["Watchlist"]; !ok {
		t.Fatalf("expected Watchlist section")
	}

	// 404 branches for GetMovieById, GetPersonById, GetCollectionById
	for _, path := range []string{"/api/movies/99999", "/api/people/99999", "/api/collections/99999"} {
		w = httptest.NewRecorder()
		req = httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		r.ServeHTTP(w, req)
		if w.Code != http.StatusNotFound {
			t.Fatalf("expected 404 for %s, got %d", path, w.Code)
		}
	}
}
