package scanner

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mao/internal/db"
	"mao/internal/mediainfo"
	"mao/internal/tmdb"
)

type scannerRoundTrip func(*http.Request) (*http.Response, error)

func (f scannerRoundTrip) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func TestIsSupportedMediaFileAndScanAllLibraries(t *testing.T) {
	if !IsSupportedMediaFile("/movies/film.MKV") || IsSupportedMediaFile("/movies/.hidden.mkv") || IsSupportedMediaFile("/movies/notes.txt") {
		t.Fatalf("unexpected IsSupportedMediaFile result")
	}

	ctx := context.Background()
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	libDir := t.TempDir()
	_ = os.WriteFile(filepath.Join(libDir, "Interstellar.2014.1080p.mkv"), []byte("video"), 0644)
	_ = os.WriteFile(filepath.Join(libDir, ".hidden.mp4"), []byte("ignore"), 0644)
	_ = os.WriteFile(filepath.Join(libDir, "readme.txt"), []byte("ignore"), 0644)

	if _, err := database.CreateLibrary(ctx, "Movies", libDir); err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}

	tmdbClient := tmdb.NewClientWithHTTPClient("tok", &http.Client{
		Transport: scannerRoundTrip(func(req *http.Request) (*http.Response, error) {
			if strings.Contains(req.URL.Path, "/search/movie") {
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(strings.NewReader(`{"page":1,"total_results":1,"results":[{"id":157336,"title":"Interstellar","release_date":"2014-11-05"}]}`)),
					Header:     make(http.Header),
				}, nil
			}
			return &http.Response{
				StatusCode: http.StatusNotFound,
				Body:       io.NopCloser(strings.NewReader(`{}`)),
				Header:     make(http.Header),
			}, nil
		}),
	})

	syncedID := 0
	mi := mediainfo.NewInspector()
	sc := NewScanner(database, mi, tmdbClient, func(ctx context.Context, movieID int) error {
		syncedID = movieID
		return database.SaveMovie(ctx, movieID, map[string]interface{}{"id": movieID, "title": "Interstellar"})
	})

	if err := sc.ScanAllLibraries(ctx); err != nil {
		t.Fatalf("ScanAllLibraries failed: %v", err)
	}
	st := sc.GetStatus()
	if st.IsScanning || st.FilesFound != 1 || st.FilesMatched != 1 || syncedID != 157336 {
		t.Fatalf("unexpected scan status: %+v (syncedID=%d)", st, syncedID)
	}

	// Watcher lifecycle: NewWatcher -> Start -> AddPath -> RemovePath -> Stop
	w, err := NewWatcher(sc, database)
	if err != nil {
		t.Fatalf("NewWatcher: %v", err)
	}
	if err := w.Start(ctx); err != nil {
		t.Fatalf("Watcher.Start: %v", err)
	}
	subDir := filepath.Join(libDir, "sub")
	_ = os.MkdirAll(subDir, 0755)
	_ = w.AddPath(1, subDir)
	w.RemovePath(subDir)
	w.Stop()
}
