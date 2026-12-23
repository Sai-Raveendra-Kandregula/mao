package media

import (
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func makeTestJPEGBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{R: 120, G: 80, B: 200, A: 255})
		}
	}
	tmp := filepath.Join(t.TempDir(), "sample.jpg")
	f, err := os.Create(tmp)
	if err != nil {
		t.Fatal(err)
	}
	if err := jpeg.Encode(f, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	f.Close()
	b, err := os.ReadFile(tmp)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestStorageSaveAndThumbnails(t *testing.T) {
	dir := t.TempDir()
	store, err := NewStorage(dir)
	if err != nil {
		t.Fatalf("NewStorage failed: %v", err)
	}

	jpegBytes := makeTestJPEGBytes(t, 800, 1200)
	hits := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits++
		if r.URL.Path == "/fail" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write(jpegBytes)
	}))
	defer srv.Close()

	// Empty inputs return empty string without error
	if u, err := store.SaveImage(context.Background(), "", "a.jpg"); err != nil || u != "" {
		t.Fatalf("expected empty url for empty input, got %q, %v", u, err)
	}

	// Failed HTTP status
	if _, err := store.SaveImage(context.Background(), srv.URL+"/fail", "550/fail.jpg"); err == nil {
		t.Fatalf("expected error on 404 image response")
	}

	// SaveMovieImage for poster.jpg auto-generates poster_thumb.jpg
	url, err := store.SaveImageFromURL(context.Background(), srv.URL+"/poster.jpg", 550, "poster.jpg")
	if err != nil {
		t.Fatalf("SaveImageFromURL failed: %v", err)
	}
	if url != "/images/550/poster.jpg" {
		t.Fatalf("unexpected url: %q", url)
	}

	// Deduplicated second call should not hit HTTP server again
	prevHits := hits
	url2, err := store.SaveImage(context.Background(), srv.URL+"/poster.jpg", "550/poster.jpg")
	if err != nil || url2 != url || hits != prevHits {
		t.Fatalf("expected deduplicated cache hit, hits=%d->%d, url2=%q, err=%v", prevHits, hits, url2, err)
	}

	// EnsurePosterThumbnail returns existing thumbnail
	thumbURL, err := store.EnsurePosterThumbnail(550)
	if err != nil || thumbURL != "/images/550/poster_thumb.jpg" {
		t.Fatalf("expected poster_thumb.jpg url, got %q (%v)", thumbURL, err)
	}

	// Remove thumb and verify EnsurePosterThumbnail regenerates it from poster.jpg
	_ = os.Remove(filepath.Join(dir, "550", "poster_thumb.jpg"))
	thumbURL, err = store.EnsurePosterThumbnail(550)
	if err != nil || thumbURL != "/images/550/poster_thumb.jpg" {
		t.Fatalf("expected regenerated poster_thumb.jpg, got %q (%v)", thumbURL, err)
	}

	// Missing movie returns empty string
	missingThumb, err := store.EnsurePosterThumbnail(99999)
	if err != nil || missingThumb != "" {
		t.Fatalf("expected empty thumb for missing movie, got %q (%v)", missingThumb, err)
	}
}
