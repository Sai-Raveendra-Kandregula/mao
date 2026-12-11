package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"mao/internal/db"
)

func TestMovieFiltersEndpoint(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory db: %v", err)
	}
	defer database.Close()

	imagesDir := t.TempDir()
	server := NewServer(database, nil, nil)
	router, err := SetupRouter(server, imagesDir)
	if err != nil {
		t.Fatalf("failed to setup router: %v", err)
	}

	setupPayload := SetupServerRequest{
		ServerName:       "TestServer",
		AdminUsername:    "admin",
		AdminPassword:    "password123",
		AdminProfileName: "Owner",
	}
	b, _ := json.Marshal(setupPayload)
	wSetup := httptest.NewRecorder()
	reqSetup, _ := http.NewRequest("POST", "/api/auth/setup", bytes.NewReader(b))
	reqSetup.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(wSetup, reqSetup)
	if wSetup.Code != http.StatusOK {
		t.Fatalf("expected 200 for setup, got %d: %s", wSetup.Code, wSetup.Body.String())
	}
	var authRes AuthLoginResponse
	if err := json.Unmarshal(wSetup.Body.Bytes(), &authRes); err != nil {
		t.Fatalf("failed to unmarshal setup response: %v", err)
	}

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/api/movies/filters", nil)
	req.Header.Set("Authorization", "Bearer "+authRes.Token)
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for /api/movies/filters, got %d: %s", w.Code, w.Body.String())
	}

	var res MovieFiltersResponse
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatalf("failed to unmarshal response: %v", err)
	}

	wMovies := httptest.NewRecorder()
	reqMovies, _ := http.NewRequest("GET", "/api/movies?video_codec=HEVC&audio_format=DD%2B", nil)
	reqMovies.Header.Set("Authorization", "Bearer "+authRes.Token)
	router.ServeHTTP(wMovies, reqMovies)
	if wMovies.Code != http.StatusOK {
		t.Fatalf("expected 200 for filtered /api/movies, got %d: %s", wMovies.Code, wMovies.Body.String())
	}
}
