package scanner

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"mao/internal/db"
)

func TestScanLibraryPrunesMissingFiles(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("failed to open db: %v", err)
	}
	defer d.Close()

	libDir := t.TempDir()
	lib, err := d.CreateLibrary(ctx, "Movies", libDir)
	if err != nil {
		t.Fatalf("failed to create library: %v", err)
	}

	if err := d.SaveMovie(ctx, 1, map[string]interface{}{
		"id":           1,
		"title":        "Dune",
		"overview":     "Desert epic",
		"release_date": "2021-10-22",
	}); err != nil {
		t.Fatalf("SaveMovie: %v", err)
	}

	keepPath := filepath.Join(libDir, "Dune.2021.1080p.mkv")
	if err := os.WriteFile(keepPath, []byte("keep"), 0644); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	info, err := os.Stat(keepPath)
	if err != nil {
		t.Fatalf("Stat: %v", err)
	}

	missingPath := filepath.Join(libDir, "Dune.2021.4K.mkv")
	movieID := 1

	if err := d.UpsertMediaFile(ctx, &db.MediaFile{
		LibraryID:   lib.ID,
		MovieID:     &movieID,
		FilePath:    keepPath,
		FileName:    filepath.Base(keepPath),
		FileSize:    info.Size(),
		ModTime:     info.ModTime(),
		Extension:   ".mkv",
		VideoCodec:  "AVC",
		MatchStatus: "matched",
	}); err != nil {
		t.Fatalf("UpsertMediaFile keep: %v", err)
	}

	if err := d.UpsertMediaFile(ctx, &db.MediaFile{
		LibraryID:   lib.ID,
		MovieID:     &movieID,
		FilePath:    missingPath,
		FileName:    filepath.Base(missingPath),
		FileSize:    1234,
		ModTime:     time.Now(),
		Extension:   ".mkv",
		VideoCodec:  "HEVC",
		MatchStatus: "matched",
	}); err != nil {
		t.Fatalf("UpsertMediaFile missing: %v", err)
	}

	sc := NewScanner(d, nil, nil, nil)
	if err := sc.ScanLibrary(ctx, lib.ID); err != nil {
		t.Fatalf("ScanLibrary failed: %v", err)
	}

	files, err := d.GetMediaFilesForMovie(ctx, movieID)
	if err != nil {
		t.Fatalf("GetMediaFilesForMovie failed: %v", err)
	}
	if len(files) != 1 || files[0].FilePath != keepPath {
		t.Fatalf("expected only %q to remain, got %+v", keepPath, files)
	}
}
