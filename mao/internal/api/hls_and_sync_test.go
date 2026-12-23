package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
	"mao/internal/media"
	"mao/internal/mediainfo"
	"mao/internal/scanner"
	"mao/internal/stream"
	"mao/internal/tmdb"
)

func TestHLSAndVTTAndRouterHandlers(t *testing.T) {
	gin.SetMode(gin.TestMode)
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	tmp := t.TempDir()
	mediaDir := filepath.Join(tmp, "media")
	srtPath := filepath.Join(tmp, "sub.srt")
	if err := os.WriteFile(srtPath, []byte("1\n00:00:00,100 --> 00:00:01,500\nLine 1\n"), 0644); err != nil {
		t.Fatal(err)
	}
	vidPath := filepath.Join(tmp, "test.mp4")
	cmd := exec.Command("ffmpeg",
		"-hide_banner", "-loglevel", "error",
		"-f", "lavfi", "-i", "color=c=black:s=160x90:d=2",
		"-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
		"-i", srtPath,
		"-c:v", "libx264", "-c:a", "aac", "-c:s", "mov_text", "-t", "2",
		"-y", vidPath,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("ffmpeg failed: %v (%s)", err, string(out))
	}

	ctx := context.Background()
	lib, err := database.CreateLibrary(ctx, "Movies", tmp)
	if err != nil {
		t.Fatal(err)
	}
	_ = database.SaveMovie(ctx, 100, map[string]any{"id": 100, "title": "Test Movie", "runtime": 1})
	movieID := 100

	miJSON := `{"media":{"track":[{"@type":"Audio","StreamOrder":"1","Format":"AAC","Language":"eng","Channels":"2"},{"@type":"Text","StreamOrder":"2","Format":"UTF-8","Language":"eng","Title":"English"}]}}`
	mf := &db.MediaFile{
		LibraryID:     lib.ID,
		FilePath:      vidPath,
		FileName:      "test.mp4",
		Extension:     ".mp4",
		MovieID:       &movieID,
		MatchStatus:   "matched",
		VideoCodec:    "h264",
		MediaInfoJSON: miJSON,
	}
	if err := database.UpsertMediaFile(ctx, mf); err != nil {
		t.Fatal(err)
	}
	mfs, err := database.GetMediaFilesForMovie(ctx, movieID)
	if err != nil || len(mfs) == 0 {
		t.Fatalf("GetMediaFilesForMovie: %v (%d)", err, len(mfs))
	}
	mfID := mfs[0].ID

	mgr := stream.NewManager()
	ins := mediainfo.NewInspector()
	store, err := media.NewStorage(mediaDir)
	if err != nil {
		t.Fatal(err)
	}
	sc := scanner.NewScanner(database, ins, nil, nil)
	srv := NewServer(database, store, nil)
	_ = sc
	_ = ins
	srv.streamMgr = mgr
	r, err := SetupRouter(srv, mediaDir)
	if err != nil || r == nil {
		t.Fatalf("SetupRouter failed: %v", err)
	}

	// Auth setup for protected routes
	user, prof, err := database.CreateAdminSetup(ctx, "admin", "pass1234", "Admin", "#fff", nil)
	if err != nil {
		t.Fatal(err)
	}
	_ = user
	cCtx := func(method, url string) (*httptest.ResponseRecorder, *gin.Context) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(method, url, nil)
		c.Set(ContextKeyProfile, prof)
		return w, c
	}

	// handleMediaHls: invalid id, not found, valid
	w, c := cCtx(http.MethodGet, "/api/media/bad/hls")
	c.Params = gin.Params{{Key: "id", Value: "bad"}}
	srv.handleMediaHls(c)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", w.Code)
	}

	w, c = cCtx(http.MethodGet, "/api/media/99999/hls")
	c.Params = gin.Params{{Key: "id", Value: "99999"}}
	srv.handleMediaHls(c)
	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", w.Code)
	}

	w, c = cCtx(http.MethodGet, "/api/media/hls?audio=0&sub=0&start=0")
	c.Params = gin.Params{{Key: "id", Value: itoa(mfID)}}
	srv.handleMediaHls(c)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "#EXTM3U") {
		t.Fatalf("handleMediaHls failed: %d %s", w.Code, w.Body.String())
	}

	// handleMovieHls: invalid id, not found, valid
	w, c = cCtx(http.MethodGet, "/api/movies/bad/hls")
	c.Params = gin.Params{{Key: "id", Value: "bad"}}
	srv.handleMovieHls(c)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", w.Code)
	}

	w, c = cCtx(http.MethodGet, "/api/movies/99999/hls")
	c.Params = gin.Params{{Key: "id", Value: "99999"}}
	srv.handleMovieHls(c)
	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d", w.Code)
	}

	w, c = cCtx(http.MethodGet, "/api/movies/100/hls?audio=0&sub=0&start=0")
	c.Params = gin.Params{{Key: "id", Value: "100"}}
	srv.handleMovieHls(c)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "#EXTM3U") {
		t.Fatalf("handleMovieHls failed: %d %s", w.Code, w.Body.String())
	}

	// handleSubtitleVtt: invalid media id, invalid track id, missing mf, missing track, valid
	for _, tc := range []struct {
		id, track string
		want      int
	}{
		{"bad", "0.vtt", http.StatusBadRequest},
		{itoa(mfID), "bad.vtt", http.StatusBadRequest},
		{"99999", "0.vtt", http.StatusNotFound},
		{itoa(mfID), "99.vtt", http.StatusNotFound},
	} {
		w, c = cCtx(http.MethodGet, "/api/media/sub")
		c.Params = gin.Params{{Key: "id", Value: tc.id}, {Key: "track", Value: tc.track}}
		srv.handleSubtitleVtt(c)
		if w.Code != tc.want {
			t.Fatalf("handleSubtitleVtt(%s,%s): want %d got %d", tc.id, tc.track, tc.want, w.Code)
		}
	}

	w, c = cCtx(http.MethodGet, "/api/media/sub?start=0")
	c.Params = gin.Params{{Key: "id", Value: itoa(mfID)}, {Key: "track", Value: "1.vtt"}}
	srv.handleSubtitleVtt(c)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "WEBVTT") {
		t.Fatalf("handleSubtitleVtt valid failed: %d %s", w.Code, w.Body.String())
	}
}

func TestSyncMovieAndBackfillKeywords(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "/movie/200/keywords"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id":       200,
				"keywords": []map[string]any{{"id": 1, "name": "space"}},
			})
		case strings.Contains(r.URL.Path, "/movie/200/credits"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"cast": []map[string]any{{"id": 11, "name": "Actor One", "character": "Hero", "order": 0, "profile_path": "/p11.jpg"}},
				"crew": []map[string]any{{"id": 12, "name": "Dir One", "job": "Director", "department": "Directing", "profile_path": "/p12.jpg"}},
			})
		case strings.Contains(r.URL.Path, "/movie/200/release_dates"):
			_ = json.NewEncoder(w).Encode(map[string]any{"results": []any{}})
		case strings.Contains(r.URL.Path, "/movie/200/images"):
			_ = json.NewEncoder(w).Encode(map[string]any{"logos": []map[string]any{{"file_path": "/logo200.png", "iso_639_1": "en"}}})
		case strings.HasSuffix(r.URL.Path, "/movie/200"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id":                200,
				"title":             "Space Odyssey",
				"original_language": "en",
				"poster_path":       "/poster200.jpg",
				"backdrop_path":     "/backdrop200.jpg",
				"belongs_to_collection": map[string]any{"id": 77, "name": "Space Saga"},
				"keywords":          map[string]any{"keywords": []map[string]any{{"id": 1, "name": "space"}}},
			})
		default:
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("fake-img-bytes"))
		}
	}))
	defer ts.Close()

	client := tmdb.NewClientWithHTTPClient("test-token", &http.Client{
		Transport: roundTripRewrite{baseURL: ts.URL, inner: http.DefaultTransport},
	})
	mediaDir := filepath.Join(t.TempDir(), "media")
	store, err := media.NewStorage(mediaDir)
	if err != nil {
		t.Fatal(err)
	}
	srv := NewServer(database, store, client)

	if !isKeyCrewJob("Director") || !isKeyCrewJob("Original Music Composer") || !isKeyCrewJob("Screenplay") || isKeyCrewJob("Gaffer") {
		t.Fatalf("unexpected isKeyCrewJob behavior")
	}

	ctx := context.Background()
	if err := srv.SyncMovie(ctx, 200); err != nil {
		t.Fatalf("SyncMovie failed: %v", err)
	}

	// BackfillMissingKeywords updates a movie missing keywords/original_language
	_ = database.SaveMovie(ctx, 200, map[string]any{"id": 200, "title": "Space Odyssey"})
	srv.BackfillMissingKeywords(ctx)

	raw, err := database.GetMovieRaw(ctx, 200)
	if err != nil || !strings.Contains(string(raw), "space") {
		t.Fatalf("expected backfilled keywords in movie 200, got %s (%v)", string(raw), err)
	}
}

type roundTripRewrite struct {
	baseURL string
	inner   http.RoundTripper
}

func (rt roundTripRewrite) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	clone.URL.Scheme = "http"
	clone.URL.Host = strings.TrimPrefix(rt.baseURL, "http://")
	return rt.inner.RoundTrip(clone)
}

func itoa(v int) string {
	return strconv.Itoa(v)
}
