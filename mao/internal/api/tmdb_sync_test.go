package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"mao/internal/db"
	"mao/internal/media"
	"mao/internal/mediainfo"
	"mao/internal/scanner"
	"mao/internal/tmdb"
)

type apiRoundTripFunc func(*http.Request) (*http.Response, error)

func (f apiRoundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func TestTMDBSyncSearchAndMatchAPI(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	imagesDir := t.TempDir()
	store, err := media.NewStorage(imagesDir)
	if err != nil {
		t.Fatalf("new storage: %v", err)
	}

	tmdbClient := tmdb.NewClientWithHTTPClient("tok", &http.Client{
		Transport: apiRoundTripFunc(func(req *http.Request) (*http.Response, error) {
			switch {
			case strings.Contains(req.URL.Path, "/search/movie"):
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(strings.NewReader(`{"page":1,"total_results":1,"results":[{"id":550,"title":"Fight Club","release_date":"1999-10-15"}]}`)),
					Header:     make(http.Header),
				}, nil
			case strings.HasSuffix(req.URL.Path, "/movie/550/credits"):
				return &http.Response{
					StatusCode: http.StatusOK,
					Body: io.NopCloser(strings.NewReader(`{
						"id":550,
						"cast":[{"id":819,"name":"Edward Norton","character":"Narrator","order":0,"popularity":45}],
						"crew":[{"id":7467,"name":"David Fincher","department":"Directing","job":"Director","popularity":55}]
					}`)),
					Header: make(http.Header),
				}, nil
			case strings.HasSuffix(req.URL.Path, "/movie/550/images"):
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(strings.NewReader(`{"id":550,"backdrops":[],"logos":[],"posters":[]}`)),
					Header:     make(http.Header),
				}, nil
			case strings.HasSuffix(req.URL.Path, "/movie/550"):
				return &http.Response{
					StatusCode: http.StatusOK,
					Body: io.NopCloser(strings.NewReader(`{
						"id":550,
						"title":"Fight Club",
						"original_title":"Fight Club",
						"overview":"An insomniac office worker.",
						"release_date":"1999-10-15",
						"runtime":139,
						"original_language":"en",
						"genres":[{"id":18,"name":"Drama"}],
						"keywords":{"keywords":[{"id":1,"name":"twist"}]},
						"release_dates":{"results":[{"iso_3166_1":"US","release_dates":[{"type":3,"certification":"R","release_date":"1999-10-15"}]}]}
					}`)),
					Header: make(http.Header),
				}, nil
			case strings.HasSuffix(req.URL.Path, "/person/819"):
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(strings.NewReader(`{"id":819,"name":"Edward Norton","biography":"Actor","popularity":45}`)),
					Header:     make(http.Header),
				}, nil
			default:
				return &http.Response{
					StatusCode: http.StatusNotFound,
					Body:       io.NopCloser(strings.NewReader(`{}`)),
					Header:     make(http.Header),
				}, nil
			}
		}),
	})

	srv := NewServer(database, store, tmdbClient)
	router, err := SetupRouter(srv, imagesDir)
	if err != nil {
		t.Fatalf("setup router: %v", err)
	}

	w := doJSONRequest(t, router, "POST", "/api/auth/setup", "", SetupServerRequest{
		ServerName:       "MaoTest",
		AdminUsername:    "admin",
		AdminPassword:    "pass1234",
		AdminProfileName: "Owner",
	})
	var setupRes AuthLoginResponse
	_ = json.Unmarshal(w.Body.Bytes(), &setupRes)
	token := setupRes.Token

	// Search TMDB
	if w := doJSONRequest(t, router, "GET", "/api/tmdb/search?query=Fight+Club&year=1999", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET /api/tmdb/search: %d %s", w.Code, w.Body.String())
	}

	// SyncMovieById
	if w := doJSONRequest(t, router, "POST", "/api/movies/550/sync", token, nil); w.Code != http.StatusOK {
		t.Fatalf("POST /api/movies/550/sync: %d %s", w.Code, w.Body.String())
	}

	// GetPersonById triggers TMDB fetch for person 819
	if w := doJSONRequest(t, router, "GET", "/api/people/819", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET /api/people/819: %d %s", w.Code, w.Body.String())
	}

	// MatchMediaFile triggers SyncMovie and links file
	libDir := t.TempDir()
	lib, _ := database.CreateLibrary(ctx, "Movies", libDir)
	mf := &db.MediaFile{
		LibraryID:       lib.ID,
		FilePath:        libDir + "/fight.mkv",
		FileName:        "fight.mkv",
		FileSize:        1024,
		Extension:       ".mkv",
		ModTime:         time.Now(),
		ParsedTitle:     "Fight Club",
		MatchStatus:     "unmatched",
		DurationSeconds: 8340,
		ChaptersJSON:    "[]",
	}
	_ = database.UpsertMediaFile(ctx, mf)

	if w := doJSONRequest(t, router, "POST", fmt.Sprintf("/api/media/%d/match", mf.ID), token, map[string]interface{}{"movie_id": 550}); w.Code != http.StatusOK {
		t.Fatalf("POST /api/media/%d/match: %d %s", mf.ID, w.Code, w.Body.String())
	}

	// SetScannerAndWatcher + TriggerLibraryScan + GetScanStatus
	sc := scanner.NewScanner(database, mediainfo.NewInspector(), tmdbClient, srv.SyncMovie)
	srv.SetScannerAndWatcher(sc, nil)
	if w := doJSONRequest(t, router, "POST", "/api/libraries/scan", token, map[string]bool{"force": false}); w.Code != http.StatusOK && w.Code != http.StatusAccepted {
		t.Fatalf("POST /api/libraries/scan: %d %s", w.Code, w.Body.String())
	}
	if w := doJSONRequest(t, router, "GET", "/api/libraries/scan/status", token, nil); w.Code != http.StatusOK {
		t.Fatalf("GET /api/libraries/scan/status: %d", w.Code)
	}

	// Verify 404 on unknown movie sync
	req, _ := http.NewRequest("POST", "/api/movies/999999/sync", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	w404 := httptest.NewRecorder()
	router.ServeHTTP(w404, req)
	if w404.Code == http.StatusOK {
		t.Fatalf("expected error for unknown TMDB movie sync")
	}
}
