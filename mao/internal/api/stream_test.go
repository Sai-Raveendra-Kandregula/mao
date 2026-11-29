package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"mao/internal/db"
	"mao/internal/media"
)

func TestStreamMovieAndMediaEndpoints(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory db: %v", err)
	}
	defer database.Close()

	tempDir := t.TempDir()
	mediaDir := filepath.Join(tempDir, "media")
	imagesDir := filepath.Join(tempDir, "images")
	_ = os.MkdirAll(mediaDir, 0o755)
	_ = os.MkdirAll(imagesDir, 0o755)

	dummyFile := filepath.Join(mediaDir, "sample_movie.mp4")
	dummyContent := []byte("0123456789abcdefghij") // 20 bytes
	if err := os.WriteFile(dummyFile, dummyContent, 0o644); err != nil {
		t.Fatalf("failed to write test video file: %v", err)
	}

	storage, err := media.NewStorage(imagesDir)
	if err != nil {
		t.Fatalf("failed to create media storage: %v", err)
	}
	server := NewServer(database, storage, nil)
	router, err := SetupRouter(server, imagesDir)
	if err != nil {
		t.Fatalf("failed to setup router: %v", err)
	}

	// 1. Stream non-existent movie
	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/api/movies/99999/stream", nil)
	router.ServeHTTP(w, req)
	if w.Code != http.StatusNotFound {
		t.Errorf("expected 404 for missing movie, got %d", w.Code)
	}

	// 2. Insert library & media file linked to movie 101
	lib, err := database.CreateLibrary(context.Background(), "Movies", mediaDir)
	if err != nil {
		t.Fatalf("failed to create library: %v", err)
	}

	movieID := 101
	if err := database.SaveMovie(context.Background(), movieID, map[string]interface{}{
		"id":           movieID,
		"title":        "Test Movie",
		"overview":     "A test movie",
		"release_date": "2026-01-01",
	}); err != nil {
		t.Fatalf("failed to insert movie: %v", err)
	}

	mf := &db.MediaFile{
		LibraryID:   lib.ID,
		FilePath:    dummyFile,
		FileName:    "sample_movie.mp4",
		FileSize:    int64(len(dummyContent)),
		Extension:   ".mp4",
		MovieID:     &movieID,
		MatchStatus: "matched",
	}
	if err := database.UpsertMediaFile(context.Background(), mf); err != nil {
		t.Fatalf("failed to insert media file: %v", err)
	}

	// 3. Full stream request GET /api/movies/101/stream
	wFull := httptest.NewRecorder()
	reqFull, _ := http.NewRequest("GET", "/api/movies/101/stream", nil)
	router.ServeHTTP(wFull, reqFull)
	if wFull.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for full stream, got %d: %s", wFull.Code, wFull.Body.String())
	}
	if wFull.Header().Get("Accept-Ranges") != "bytes" {
		t.Errorf("expected Accept-Ranges: bytes, got %s", wFull.Header().Get("Accept-Ranges"))
	}
	if wFull.Header().Get("Content-Type") != "video/mp4" {
		t.Errorf("expected Content-Type: video/mp4, got %s", wFull.Header().Get("Content-Type"))
	}
	if wFull.Body.String() != string(dummyContent) {
		t.Errorf("body mismatch: got %q, expected %q", wFull.Body.String(), string(dummyContent))
	}

	// 4. Byte range request GET /api/movies/101/stream (bytes 0-9)
	wRange := httptest.NewRecorder()
	reqRange, _ := http.NewRequest("GET", "/api/movies/101/stream", nil)
	reqRange.Header.Set("Range", "bytes=0-9")
	router.ServeHTTP(wRange, reqRange)
	if wRange.Code != http.StatusPartialContent {
		t.Fatalf("expected 206 Partial Content, got %d: %s", wRange.Code, wRange.Body.String())
	}
	if wRange.Header().Get("Content-Range") != "bytes 0-9/20" {
		t.Errorf("expected Content-Range 'bytes 0-9/20', got %s", wRange.Header().Get("Content-Range"))
	}
	if wRange.Body.String() != "0123456789" {
		t.Errorf("range body mismatch: got %q, expected %q", wRange.Body.String(), "0123456789")
	}

	// 5. Byte range request GET /api/media/{id}/stream (bytes 10-19)
	wMediaRange := httptest.NewRecorder()
	reqMediaRange, _ := http.NewRequest("GET", "/api/media/1/stream", nil)
	reqMediaRange.Header.Set("Range", "bytes=10-19")
	router.ServeHTTP(wMediaRange, reqMediaRange)
	if wMediaRange.Code != http.StatusPartialContent {
		t.Fatalf("expected 206 Partial Content for media stream, got %d: %s", wMediaRange.Code, wMediaRange.Body.String())
	}
	if wMediaRange.Header().Get("Content-Range") != "bytes 10-19/20" {
		t.Errorf("expected Content-Range 'bytes 10-19/20', got %s", wMediaRange.Header().Get("Content-Range"))
	}
	if wMediaRange.Body.String() != "abcdefghij" {
		t.Errorf("media range body mismatch: got %q, expected %q", wMediaRange.Body.String(), "abcdefghij")
	}
}

func TestResolveAudioStreamIndex(t *testing.T) {
	mf := &db.MediaFile{
		MediaInfoJSON: `{
			"media": {
				"track": [
					{"@type": "General"},
					{"@type": "Video", "ID": "1"},
					{"@type": "Audio", "ID": "2", "Title": "DTS-HD MA 7.1"},
					{"@type": "Audio", "ID": "3", "Title": "AC3 5.1"}
				]
			}
		}`,
	}

	// Track ID 2 should be audio index 0
	if idx := resolveAudioStreamIndex(mf, 2); idx != 0 {
		t.Errorf("expected 0 for ID 2, got %d", idx)
	}

	// Track ID 3 should be audio index 1
	if idx := resolveAudioStreamIndex(mf, 3); idx != 1 {
		t.Errorf("expected 1 for ID 3, got %d", idx)
	}

	// Default when track ID not found or 0
	if idx := resolveAudioStreamIndex(mf, 0); idx != 0 {
		t.Errorf("expected 0 for default, got %d", idx)
	}
}

func TestResolveSubtitleStreamIndex(t *testing.T) {
	mf := &db.MediaFile{
		MediaInfoJSON: `{
			"media": {
				"track": [
					{"@type": "General"},
					{"@type": "Video", "ID": "1"},
					{"@type": "Audio", "ID": "2"},
					{"@type": "Text", "ID": "4", "Title": "English SRT"},
					{"@type": "Text", "ID": "5", "Title": "English SDH"}
				]
			}
		}`,
	}

	if idx := resolveSubtitleStreamIndex(mf, 4); idx != 0 {
		t.Errorf("expected 0 for ID 4, got %d", idx)
	}

	if idx := resolveSubtitleStreamIndex(mf, 5); idx != 1 {
		t.Errorf("expected 1 for ID 5, got %d", idx)
	}

	if idx := resolveSubtitleStreamIndex(mf, 99); idx != -1 {
		t.Errorf("expected -1 for unknown ID, got %d", idx)
	}
}

func TestSubtitleVttEndpointWithStart(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory db: %v", err)
	}
	defer database.Close()

	tempDir := t.TempDir()
	imagesDir := filepath.Join(tempDir, "images")
	_ = os.MkdirAll(imagesDir, 0o755)

	storage, err := media.NewStorage(imagesDir)
	if err != nil {
		t.Fatalf("failed to create media storage: %v", err)
	}
	server := NewServer(database, storage, nil)
	router, err := SetupRouter(server, imagesDir)
	if err != nil {
		t.Fatalf("failed to setup router: %v", err)
	}

	// 1. Missing media file returns 404
	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/api/media/999/subtitles/1.vtt?start=60", nil)
	router.ServeHTTP(w, req)
	if w.Code != http.StatusNotFound {
		t.Errorf("expected 404 for missing media file, got %d", w.Code)
	}

	// 2. Insert library & media file with subtitle track
	lib, err := database.CreateLibrary(context.Background(), "Movies", tempDir)
	if err != nil {
		t.Fatalf("failed to create library: %v", err)
	}

	mf := &db.MediaFile{
		LibraryID:   lib.ID,
		FilePath:    "/nonexistent/dummy.mkv",
		FileName:    "dummy.mkv",
		FileSize:    1000,
		Extension:   ".mkv",
		MatchStatus: "matched",
		MediaInfoJSON: `{
			"media": {
				"track": [
					{"@type": "General"},
					{"@type": "Video", "ID": "1"},
					{"@type": "Text", "ID": "2", "Title": "English"}
				]
			}
		}`,
	}
	if err := database.UpsertMediaFile(context.Background(), mf); err != nil {
		t.Fatalf("failed to insert media file: %v", err)
	}

	// Request invalid track ID returns 404
	wInv := httptest.NewRecorder()
	reqInv, _ := http.NewRequest("GET", "/api/media/1/subtitles/99.vtt?start=120", nil)
	router.ServeHTTP(wInv, reqInv)
	if wInv.Code != http.StatusNotFound {
		t.Errorf("expected 404 for invalid subtitle track, got %d", wInv.Code)
	}
}

func TestStopHlsEndpoint(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory db: %v", err)
	}
	defer database.Close()

	tempDir := t.TempDir()
	imagesDir := filepath.Join(tempDir, "images")
	_ = os.MkdirAll(imagesDir, 0o755)

	storage, err := media.NewStorage(imagesDir)
	if err != nil {
		t.Fatalf("failed to create media storage: %v", err)
	}
	server := NewServer(database, storage, nil)
	router, err := SetupRouter(server, imagesDir)
	if err != nil {
		t.Fatalf("failed to setup router: %v", err)
	}

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("POST", "/api/hls/stop", nil)
	req.RemoteAddr = "192.168.1.55:12345"
	req.Header.Set("User-Agent", "TestClient/1.0")
	router.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Errorf("expected 204 No Content, got %d", w.Code)
	}
}

func TestCreatePlaybackSessionEndpoint(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory db: %v", err)
	}
	defer database.Close()

	tempDir := t.TempDir()
	imagesDir := filepath.Join(tempDir, "images")
	mediaDir := filepath.Join(tempDir, "media")
	_ = os.MkdirAll(imagesDir, 0o755)
	_ = os.MkdirAll(mediaDir, 0o755)

	dummyFile := filepath.Join(mediaDir, "session_movie.mp4")
	genCmd := exec.Command("ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=30", "-f", "lavfi", "-i", "sine=duration=2:frequency=1000", "-c:v", "libx264", "-c:a", "aac", dummyFile)
	if err := genCmd.Run(); err != nil {
		t.Fatalf("failed to generate dummy test video: %v", err)
	}

	storage, err := media.NewStorage(imagesDir)
	if err != nil {
		t.Fatalf("failed to create media storage: %v", err)
	}
	server := NewServer(database, storage, nil)
	router, err := SetupRouter(server, imagesDir)
	if err != nil {
		t.Fatalf("failed to setup router: %v", err)
	}

	// 1. Setup server to get token & profile
	setupPayload := SetupServerRequest{
		ServerName:       "SessionServer",
		AdminUsername:    "admin",
		AdminPassword:    "password123",
		AdminProfileName: "Owner",
	}
	bSetup, _ := json.Marshal(setupPayload)
	wSetup := httptest.NewRecorder()
	reqSetup, _ := http.NewRequest("POST", "/api/auth/setup", bytes.NewReader(bSetup))
	reqSetup.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(wSetup, reqSetup)
	if wSetup.Code != http.StatusOK {
		t.Fatalf("setup failed: %s", wSetup.Body.String())
	}
	var authRes AuthLoginResponse
	_ = json.Unmarshal(wSetup.Body.Bytes(), &authRes)
	token := authRes.Token

	// 2. Insert library, movie, and media file
	ctx := context.Background()
	lib, err := database.CreateLibrary(ctx, "Movies", mediaDir)
	if err != nil {
		t.Fatalf("failed to create library: %v", err)
	}

	movieID := 555
	_ = database.SaveMovie(ctx, movieID, map[string]interface{}{
		"id":      movieID,
		"title":   "Session Test Movie",
		"runtime": 120,
	})

	mf := &db.MediaFile{
		LibraryID:       lib.ID,
		FilePath:        dummyFile,
		FileName:        "session_movie.mp4",
		FileSize:        100,
		Extension:       ".mp4",
		DurationSeconds: 7200,
		MovieID:         &movieID,
		MatchStatus:     "matched",
	}
	if err := database.UpsertMediaFile(ctx, mf); err != nil {
		t.Fatalf("failed to insert media file: %v", err)
	}

	// Save watch progress: position 1500s, audio 2, sub 3
	mfID := mf.ID
	audio2 := 2
	sub3 := 3
	profiles, _ := database.ListProfiles(ctx)
	if len(profiles) > 0 {
		_ = database.SaveWatchProgress(ctx, profiles[0].ID, movieID, &mfID, &audio2, &sub3, 1500, 7200, false)
	}

	// 3. Initial request without body: restores saved progress
	w := httptest.NewRecorder()
	req, _ := http.NewRequest("POST", "/api/movies/555/playback/session", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	router.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var sessionResp PlaybackSessionResponse
	if err := json.Unmarshal(w.Body.Bytes(), &sessionResp); err != nil {
		t.Fatalf("failed to unmarshal PlaybackSessionResponse: %v", err)
	}
	if sessionResp.StreamId == "" || sessionResp.StreamUrl == "" {
		t.Fatalf("expected non-empty stream_id and stream_url: %+v", sessionResp)
	}
	if sessionResp.StartSeconds != 1500 {
		t.Errorf("expected StartSeconds 1500, got %f", sessionResp.StartSeconds)
	}

	// 4. Request with from_start: true
	fromStartBody := []byte(`{"from_start":true}`)
	w2 := httptest.NewRecorder()
	req2, _ := http.NewRequest("POST", "/api/movies/555/playback/session", bytes.NewReader(fromStartBody))
	req2.Header.Set("Authorization", "Bearer "+token)
	req2.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(w2, req2)

	if w2.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w2.Code, w2.Body.String())
	}

	var sessionResp2 PlaybackSessionResponse
	_ = json.Unmarshal(w2.Body.Bytes(), &sessionResp2)
	if sessionResp2.StartSeconds != 0 {
		t.Errorf("expected StartSeconds 0 when from_start=true, got %f", sessionResp2.StartSeconds)
	}
}
