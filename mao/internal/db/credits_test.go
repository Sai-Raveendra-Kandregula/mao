package db

import (
	"context"
	"path/filepath"
	"testing"
)

func TestIsWatchCompleted_CreditsVsThreshold(t *testing.T) {
	d, err := Open(filepath.Join(t.TempDir(), "test_credits_completion.db"))
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer d.Close()
	ctx := context.Background()

	lib, err := d.CreateLibrary(ctx, "Movies", "/movies")
	if err != nil {
		t.Fatalf("CreateLibrary failed: %v", err)
	}

	mf := &MediaFile{
		LibraryID:       lib.ID,
		FilePath:        "/movies/Interstellar.mkv",
		FileName:        "Interstellar.mkv",
		FileSize:        1000,
		Extension:       ".mkv",
		MatchStatus:     "matched",
		DurationSeconds: 1000,
	}
	if err := d.UpsertMediaFile(ctx, mf); err != nil {
		t.Fatalf("UpsertMediaFile failed: %v", err)
	}

	// 1. Without credits timestamps, 90% threshold applies (900/1000 = 90%)
	if d.IsWatchCompleted(ctx, &mf.ID, 890, 1000) {
		t.Fatalf("expected 890/1000 to NOT be completed without credits")
	}
	if !d.IsWatchCompleted(ctx, &mf.ID, 900, 1000) {
		t.Fatalf("expected 900/1000 to be completed at 90%% threshold")
	}

	// 2. With credits starting at 950s, 920s (92%) should NOT be completed yet, and 950s SHOULD be completed
	start := 950.0
	end := 995.0
	if err := d.SaveMediaFileCredits(ctx, mf.ID, &start, &end, "chapters"); err != nil {
		t.Fatalf("SaveMediaFileCredits failed: %v", err)
	}
	if d.IsWatchCompleted(ctx, &mf.ID, 920, 1000) {
		t.Fatalf("expected 920s before credits (950s) to NOT be completed")
	}
	if !d.IsWatchCompleted(ctx, &mf.ID, 950, 1000) {
		t.Fatalf("expected 950s at credits start to be completed")
	}
}
