package api

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
	"mao/internal/media"
)

func BenchmarkGetHome(b *testing.B) {
	gin.SetMode(gin.TestMode)
	database, err := db.Open(":memory:")
	if err != nil {
		b.Fatal(err)
	}
	defer database.Close()

	ctx := context.Background()
	user, prof, err := database.CreateAdminSetup(ctx, "admin", "secret123", "Admin", "#fff", nil)
	if err != nil {
		b.Fatal(err)
	}
	tok := "bench-tok"
	if err := database.CreateSession(ctx, tok, user.ID, &prof.ID, "dev", "web", "127.0.0.1", time.Now().Add(time.Hour)); err != nil {
		b.Fatal(err)
	}
	lib, err := database.CreateLibrary(ctx, "Movies", b.TempDir())
	if err != nil {
		b.Fatal(err)
	}
	for i := 1; i <= 40; i++ {
		title := fmt.Sprintf("Movie %d", i)
		_ = database.SaveMovie(ctx, i, map[string]any{
			"id":                i,
			"title":             title,
			"overview":          "Overview text for benchmarking home endpoint.",
			"release_date":      "2022-05-01",
			"vote_average":      7.0 + float64(i%3)*0.5,
			"original_language": "en",
			"keywords":          []string{"action", "adventure", "sci-fi"},
			"genres":            []map[string]any{{"id": 28, "name": "Action"}, {"id": 878, "name": "Sci-Fi"}},
			"images":            map[string]any{"poster_url": fmt.Sprintf("/images/p%d.jpg", i)},
		})
		mid := i
		_ = database.UpsertMediaFile(ctx, &db.MediaFile{
			LibraryID:   lib.ID,
			FilePath:    fmt.Sprintf("/movies/%d.mkv", i),
			FileName:    fmt.Sprintf("%d.mkv", i),
			Extension:   ".mkv",
			MovieID:     &mid,
			MatchStatus: "matched",
		})
		if i <= 10 {
			_ = database.SaveWatchProgress(ctx, prof.ID, i, nil, nil, nil, 600, 3600, false)
		}
		if i > 10 && i <= 15 {
			_ = database.SaveWatchProgress(ctx, prof.ID, i, nil, nil, nil, 3600, 3600, true)
			_ = database.SetProfileMovieReaction(ctx, prof.ID, i, db.ReactionLike)
		}
	}

	mediaDir := b.TempDir()
	store, err := media.NewStorage(mediaDir)
	if err != nil {
		b.Fatal(err)
	}
	srv := NewServer(database, store, nil)
	r, err := SetupRouter(srv, mediaDir)
	if err != nil {
		b.Fatal(err)
	}

	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/home", nil)
		req.Header.Set("Authorization", "Bearer "+tok)
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			b.Fatalf("GET /api/home failed: %d", w.Code)
		}
	}
}
