package scanner

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/fsnotify/fsnotify"
	"mao/internal/db"
	"mao/internal/mediainfo"
)

func TestWatcherHandleEventAndFileStability(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	tmp := t.TempDir()
	ctx := context.Background()
	lib, err := database.CreateLibrary(ctx, "Movies", tmp)
	if err != nil {
		t.Fatal(err)
	}

	// isFileSizeStable checks
	missing := filepath.Join(tmp, "missing.mkv")
	if isFileSizeStable(missing, 5*time.Millisecond) {
		t.Fatalf("expected false for missing file")
	}
	empty := filepath.Join(tmp, "empty.mkv")
	if err := os.WriteFile(empty, nil, 0644); err != nil {
		t.Fatal(err)
	}
	if isFileSizeStable(empty, 5*time.Millisecond) {
		t.Fatalf("expected false for empty file")
	}
	nonEmpty := filepath.Join(tmp, "movie.mkv")
	if err := os.WriteFile(nonEmpty, []byte("hello"), 0644); err != nil {
		t.Fatal(err)
	}
	if !isFileSizeStable(nonEmpty, 5*time.Millisecond) {
		t.Fatalf("expected true for stable non-empty file")
	}

	sc := NewScanner(database, mediainfo.NewInspector(), nil, nil)
	w, err := NewWatcher(sc, database)
	if err != nil {
		t.Fatal(err)
	}
	defer w.Stop()

	if err := w.AddPath(lib.ID, tmp); err != nil {
		t.Fatal(err)
	}

	// Create directory event
	subDir := filepath.Join(tmp, "SubFolder")
	if err := os.MkdirAll(subDir, 0755); err != nil {
		t.Fatal(err)
	}
	w.handleEvent(fsnotify.Event{Name: subDir, Op: fsnotify.Create})

	// Create & write media file event -> sets debouncer
	mediaFile := filepath.Join(tmp, "Inception.2010.mkv")
	if err := os.WriteFile(mediaFile, []byte("video"), 0644); err != nil {
		t.Fatal(err)
	}
	w.handleEvent(fsnotify.Event{Name: mediaFile, Op: fsnotify.Create})
	w.handleEvent(fsnotify.Event{Name: mediaFile, Op: fsnotify.Write})

	// Stop debouncer cleanly before removing
	w.mu.Lock()
	if tm, ok := w.debouncers[mediaFile]; ok {
		tm.Stop()
		delete(w.debouncers, mediaFile)
	}
	w.mu.Unlock()

	// Remove event
	w.handleEvent(fsnotify.Event{Name: mediaFile, Op: fsnotify.Remove})

	// ProcessFile direct call
	_ = sc.ProcessFile(ctx, lib.ID, mediaFile)
}
