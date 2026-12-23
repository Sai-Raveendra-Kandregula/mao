package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"testing"
	"time"

	"mao/internal/db"
	"mao/internal/media"
)

func doJSONRequest(t *testing.T, router http.Handler, method, path, token string, body interface{}) *httptest.ResponseRecorder {
	t.Helper()
	var bodyReader *bytes.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		bodyReader = bytes.NewReader(b)
	} else {
		bodyReader = bytes.NewReader(nil)
	}
	req, _ := http.NewRequest(method, path, bodyReader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w
}

func TestComprehensiveAPIEndpoints(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	imagesDir := t.TempDir()
	store, err := media.NewStorage(imagesDir)
	if err != nil {
		t.Fatalf("new media storage: %v", err)
	}
	srv := NewServer(database, store, nil)
	router, err := SetupRouter(srv, imagesDir)
	if err != nil {
		t.Fatalf("setup router: %v", err)
	}

	// Setup admin
	w := doJSONRequest(t, router, "POST", "/api/auth/setup", "", SetupServerRequest{
		ServerName:       "MaoTest",
		AdminUsername:    "admin",
		AdminPassword:    "pass1234",
		AdminProfileName: "Owner",
	})
	if w.Code != http.StatusOK {
		t.Fatalf("setup failed: %d %s", w.Code, w.Body.String())
	}
	var setupRes AuthLoginResponse
	_ = json.Unmarshal(w.Body.Bytes(), &setupRes)
	token := setupRes.Token

	// Users & Profiles CRUD + Config
	if w := doJSONRequest(t, router, "GET", "/api/users", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET /api/users: %d", w.Code)
	}
	if w := doJSONRequest(t, router, "GET", "/api/profiles", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET /api/profiles: %d", w.Code)
	}

	// Create and update/delete second user
	w = doJSONRequest(t, router, "POST", "/api/users", token, map[string]interface{}{
		"username": "bob",
		"password": "password1",
		"is_admin": false,
	})
	if w.Code != http.StatusCreated && w.Code != http.StatusOK {
		t.Fatalf("POST /api/users: %d %s", w.Code, w.Body.String())
	}
	var createdUser UserItem
	_ = json.Unmarshal(w.Body.Bytes(), &createdUser)

	if w := doJSONRequest(t, router, "PATCH", fmt.Sprintf("/api/users/%d", createdUser.Id), token, map[string]interface{}{
		"is_admin": true,
	}); w.Code != http.StatusOK {
		t.Fatalf("PATCH /api/users: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "DELETE", fmt.Sprintf("/api/users/%d", createdUser.Id), token, nil); w.Code != http.StatusOK {
		t.Fatalf("DELETE /api/users: %d %s", w.Code, w.Body.String())
	}

	// Create, update, delete second profile
	w = doJSONRequest(t, router, "POST", "/api/profiles", token, map[string]interface{}{
		"name":         "Kids",
		"avatar_color": "#222222",
		"avatar_icon":  "smile",
		"is_admin":     false,
	})
	if w.Code != http.StatusCreated && w.Code != http.StatusOK {
		t.Fatalf("POST /api/profiles: %d %s", w.Code, w.Body.String())
	}
	var createdProfile ProfileItem
	_ = json.Unmarshal(w.Body.Bytes(), &createdProfile)

	if w := doJSONRequest(t, router, "PATCH", fmt.Sprintf("/api/profiles/%d", createdProfile.Id), token, map[string]interface{}{
		"name": "Teens",
	}); w.Code != http.StatusOK {
		t.Fatalf("PATCH /api/profiles: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "DELETE", fmt.Sprintf("/api/profiles/%d", createdProfile.Id), token, nil); w.Code != http.StatusOK {
		t.Fatalf("DELETE /api/profiles: %d %s", w.Code, w.Body.String())
	}

	// Update server config
	if w := doJSONRequest(t, router, "PATCH", "/api/config", token, map[string]interface{}{
		"server_name":                  "Updated Mao",
		"completion_threshold_percent": 92,
		"watch_again_cooldown_days":    10,
		"show_single_item_collections": true,
	}); w.Code != http.StatusOK {
		t.Fatalf("PATCH /api/config: %d %s", w.Code, w.Body.String())
	}

	// Libraries CRUD + scan status
	libDir := t.TempDir()
	w = doJSONRequest(t, router, "POST", "/api/libraries", token, map[string]interface{}{
		"name": "Movies",
		"path": libDir,
	})
	if w.Code != http.StatusCreated && w.Code != http.StatusOK {
		t.Fatalf("POST /api/libraries: %d %s", w.Code, w.Body.String())
	}
	var lib Library
	_ = json.Unmarshal(w.Body.Bytes(), &lib)

	if w := doJSONRequest(t, router, "GET", "/api/libraries", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET /api/libraries: %d", w.Code)
	}
	if w := doJSONRequest(t, router, "GET", "/api/libraries/scan/status", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET /api/libraries/scan/status: %d", w.Code)
	}

	// Seed movies, media file, collection, person
	_ = database.SaveMovie(ctx, 550, map[string]interface{}{
		"id":           550,
		"title":        "Fight Club",
		"overview":     "First rule.",
		"release_date": "1999-10-15",
		"vote_average": 8.4,
		"genres":       []map[string]interface{}{{"id": 18, "name": "Drama"}, {"id": 53, "name": "Thriller"}},
		"keywords":     []string{"twist"},
		"images":       map[string]interface{}{"poster_url": "/images/550/poster.jpg", "backdrop_url": "/images/550/backdrop.jpg"},
		"credits": map[string]interface{}{
			"cast": []map[string]interface{}{{"id": 819, "name": "Edward Norton", "character": "The Narrator", "popularity": 50}},
			"crew": []map[string]interface{}{{"id": 7467, "name": "David Fincher", "job": "Director", "popularity": 60}},
		},
	})
	_ = database.SaveMovie(ctx, 551, map[string]interface{}{
		"id":           551,
		"title":        "Se7en",
		"overview":     "Two detectives.",
		"release_date": "1995-09-22",
		"vote_average": 8.3,
		"genres":       []map[string]interface{}{{"id": 80, "name": "Crime"}, {"id": 53, "name": "Thriller"}},
		"keywords":     []string{"twist"},
		"images":       map[string]interface{}{},
	})

	mf := &db.MediaFile{
		LibraryID:       lib.Id,
		FilePath:        libDir + "/fight.mkv",
		FileName:        "fight.mkv",
		FileSize:        1024,
		Extension:       ".mkv",
		ModTime:         time.Now(),
		ParsedTitle:     "Fight Club",
		MatchStatus:     "unmatched",
		DurationSeconds: 8000,
		Resolution:      "1080p",
		VideoCodec:      "h264",
		AudioCodec:      "ac3",
		AudioChannels:   "5.1",
		ChaptersJSON:    "[]",
	}
	if err := database.UpsertMediaFile(ctx, mf); err != nil {
		t.Fatalf("UpsertMediaFile: %v", err)
	}

	// Unmatched + Match (returns 502 without TMDB client) + DB Match
	if w := doJSONRequest(t, router, "GET", "/api/media/unmatched", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET /api/media/unmatched: %d", w.Code)
	}
	_ = doJSONRequest(t, router, "POST", fmt.Sprintf("/api/media/%d/match", mf.ID), token, map[string]interface{}{"movie_id": 550})
	mid := 550
	if err := database.UpdateMediaFileMatch(ctx, mf.ID, &mid, "matched"); err != nil {
		t.Fatalf("UpdateMediaFileMatch: %v", err)
	}

	// Credits & Label endpoints
	if w := doJSONRequest(t, router, "GET", fmt.Sprintf("/api/media-files/%d/credits", mf.ID), token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET credits: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "PUT", fmt.Sprintf("/api/media-files/%d/credits", mf.ID), token, map[string]interface{}{
		"credits_start_seconds": 7500,
		"credits_end_seconds":   nil,
	}); w.Code != http.StatusOK {
		t.Fatalf("PUT credits: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "PUT", fmt.Sprintf("/api/media-files/%d/label", mf.ID), token, map[string]interface{}{
		"label": "Theatrical",
	}); w.Code != http.StatusOK {
		t.Fatalf("PUT label: %d %s", w.Code, w.Body.String())
	}

	// Seed collection & verify collection endpoints + home collections
	colID, _ := database.UpsertTMDBCollection(ctx, 100, "Fincher Picks", "Overview", "", "")
	_ = database.AddMovieToCollection(ctx, 550, colID, 1)

	// Catalog, Home, Recommendations, Reactions, Watchlist, Collections, Person
	for _, ep := range []string{
		"/api/home",
		"/api/genres",
		"/api/movies",
		"/api/movies/count",
		"/api/movies/filters",
		"/api/movies/featured",
		"/api/movies/recommended",
		"/api/movies/550",
		"/api/movies/550/similar",
		"/api/collections",
		fmt.Sprintf("/api/collections/%d", colID),
		"/api/people/819",
	} {
		if w := doJSONRequest(t, router, "GET", ep, token, nil); w.Code != http.StatusOK {
			t.Fatalf("GET %s failed: %d %s", ep, w.Code, w.Body.String())
		}
	}

	// Redetect credits (returns 200 or 202/404 depending on local file)
	_ = doJSONRequest(t, router, "POST", fmt.Sprintf("/api/media-files/%d/credits/redetect", mf.ID), token, nil)

	// Auth middleware rejection checks (unauthenticated 401)
	if w := doJSONRequest(t, router, "GET", "/api/libraries", "", nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", w.Code)
	}

	// Watchlist & Reaction
	if w := doJSONRequest(t, router, "PUT", "/api/movies/550/watchlist", token, nil); w.Code != http.StatusOK {
		t.Fatalf("PUT watchlist: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "GET", "/api/watchlist", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET watchlist: %d", w.Code)
	}
	if w := doJSONRequest(t, router, "DELETE", "/api/movies/550/watchlist", token, nil); w.Code != http.StatusOK {
		t.Fatalf("DELETE watchlist: %d", w.Code)
	}
	if w := doJSONRequest(t, router, "PUT", "/api/movies/550/reaction", token, map[string]string{"reaction": "love"}); w.Code != http.StatusOK {
		t.Fatalf("PUT reaction: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "DELETE", "/api/movies/550/reaction", token, nil); w.Code != http.StatusOK {
		t.Fatalf("DELETE reaction: %d", w.Code)
	}

	// Activity & Progress
	if w := doJSONRequest(t, router, "POST", "/api/activity/events", token, map[string]interface{}{
		"event_type": "started_playing",
		"movie_id":   550,
	}); w.Code != http.StatusOK && w.Code != http.StatusCreated && w.Code != http.StatusNoContent {
		t.Fatalf("POST activity: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "GET", "/api/activity", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET activity: %d", w.Code)
	}
	if w := doJSONRequest(t, router, "POST", "/api/user/progress", token, map[string]interface{}{
		"movie_id":         550,
		"position_seconds": 120,
		"duration_seconds": 8000,
	}); w.Code != http.StatusOK {
		t.Fatalf("POST user progress: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "GET", "/api/user/progress/550", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET movie progress: %d", w.Code)
	}

	// Unmatch + Delete Library + Logout
	if w := doJSONRequest(t, router, "POST", fmt.Sprintf("/api/media/%d/unmatch", mf.ID), token, nil); w.Code != http.StatusOK {
		t.Fatalf("POST unmatch: %d", w.Code)
	}
	if w := doJSONRequest(t, router, "DELETE", fmt.Sprintf("/api/libraries/%d", lib.Id), token, nil); w.Code != http.StatusOK && w.Code != http.StatusNoContent {
		t.Fatalf("DELETE library: %d", w.Code)
	}
	if w := doJSONRequest(t, router, "POST", "/api/auth/logout", token, nil); w.Code != http.StatusOK {
		t.Fatalf("POST logout: %d", w.Code)
	}
}

func TestStreamingAndPlaybackEndpoints(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	imagesDir := t.TempDir()
	srv := NewServer(database, nil, nil)
	router, err := SetupRouter(srv, imagesDir)
	if err != nil {
		t.Fatalf("setup router: %v", err)
	}

	w := doJSONRequest(t, router, "POST", "/api/auth/setup", "", SetupServerRequest{
		ServerName:       "StreamTest",
		AdminUsername:    "admin",
		AdminPassword:    "pass1234",
		AdminProfileName: "Owner",
	})
	var setupRes AuthLoginResponse
	_ = json.Unmarshal(w.Body.Bytes(), &setupRes)
	token := setupRes.Token

	libDir := t.TempDir()
	videoPath := libDir + "/sample.mp4"
	if ffBin, err := exec.LookPath("ffmpeg"); err == nil {
		cmd := exec.Command(ffBin, "-y", "-f", "lavfi", "-i", "color=c=black:s=160x90:d=1", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-t", "1", "-c:v", "libx264", "-c:a", "aac", videoPath)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("generate sample mp4: %v (%s)", err, string(out))
		}
	} else {
		if err := os.WriteFile(videoPath, []byte("0123456789abcdef"), 0644); err != nil {
			t.Fatalf("write sample video: %v", err)
		}
	}
	lib, _ := database.CreateLibrary(ctx, "Movies", libDir)
	_ = database.SaveMovie(ctx, 700, map[string]interface{}{
		"id":           700,
		"title":        "Sample",
		"release_date": "2024-01-01",
		"images":       map[string]interface{}{},
	})
	mid := 700
	mf := &db.MediaFile{
		LibraryID:       lib.ID,
		MovieID:         &mid,
		MatchStatus:     "matched",
		FilePath:        videoPath,
		FileName:        "sample.mp4",
		FileSize:        16,
		Extension:       ".mp4",
		ModTime:         time.Now(),
		ParsedTitle:     "Sample",
		DurationSeconds: 120,
		Resolution:      "1080p",
		VideoCodec:      "h264",
		AudioCodec:      "aac",
		AudioChannels:   "2.0",
		ChaptersJSON:    "[]",
	}
	_ = database.UpsertMediaFile(ctx, mf)

	// Direct stream by media ID and movie ID with Range header
	req, _ := http.NewRequest("GET", fmt.Sprintf("/api/media/%d/stream", mf.ID), nil)
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Range", "bytes=0-3")
	wStream := httptest.NewRecorder()
	router.ServeHTTP(wStream, req)
	if wStream.Code != http.StatusPartialContent && wStream.Code != http.StatusOK {
		t.Fatalf("expected 200/206 for media stream, got %d", wStream.Code)
	}

	reqMovie, _ := http.NewRequest("GET", "/api/movies/700/stream", nil)
	reqMovie.Header.Set("Authorization", "Bearer "+token)
	wMovieStream := httptest.NewRecorder()
	router.ServeHTTP(wMovieStream, reqMovie)
	if wMovieStream.Code != http.StatusOK {
		t.Fatalf("expected 200 for movie stream, got %d", wMovieStream.Code)
	}

	// CreatePlaybackSession with direct-play compatible capabilities
	wSess := doJSONRequest(t, router, "POST", "/api/movies/700/playback/session", token, map[string]interface{}{
		"media_file_id": mf.ID,
		"client_capabilities": map[string]interface{}{
			"video_codecs":       []string{"h264"},
			"audio_codecs":       []string{"aac"},
			"max_audio_channels": 2,
		},
	})
	if wSess.Code != http.StatusOK {
		t.Fatalf("CreatePlaybackSession failed: %d %s", wSess.Code, wSess.Body.String())
	}

	// Stop HLS + missing subtitle track
	wStop := doJSONRequest(t, router, "POST", "/api/hls/stop", token, map[string]string{"stream_id": "nonexistent"})
	if wStop.Code != http.StatusNoContent {
		t.Fatalf("expected 204 for stop HLS, got %d", wStop.Code)
	}
	wSub := doJSONRequest(t, router, "GET", fmt.Sprintf("/api/media/%d/subtitles/999.vtt", mf.ID), token, nil)
	if wSub.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for missing subtitle track, got %d", wSub.Code)
	}
}
