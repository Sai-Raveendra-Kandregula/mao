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


func TestMediaFileSegments_SaveGetClear(t *testing.T) {
	d, err := Open(filepath.Join(t.TempDir(), "test_segments.db"))
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer d.Close()
	ctx := context.Background()

	lib, err := d.CreateLibrary(ctx, "Shows", "/shows")
	if err != nil {
		t.Fatalf("CreateLibrary failed: %v", err)
	}
	mf := &MediaFile{
		LibraryID:       lib.ID,
		FilePath:        "/shows/S01E01.mkv",
		FileName:        "S01E01.mkv",
		FileSize:        500,
		Extension:       ".mkv",
		MatchStatus:     "matched",
		DurationSeconds: 2700,
	}
	if err := d.UpsertMediaFile(ctx, mf); err != nil {
		t.Fatalf("UpsertMediaFile failed: %v", err)
	}

	introStart, introEnd := 30.0, 115.0
	if err := d.SaveMediaFileSegment(ctx, mf.ID, "intro", &introStart, &introEnd, "theintrodb"); err != nil {
		t.Fatalf("SaveMediaFileSegment(intro) failed: %v", err)
	}
	creditsStart := 2500.0
	if err := d.SaveMediaFileSegment(ctx, mf.ID, "credits", &creditsStart, nil, "theintrodb"); err != nil {
		t.Fatalf("SaveMediaFileSegment(credits) failed: %v", err)
	}

	segs, err := d.GetMediaFileSegments(ctx, mf.ID)
	if err != nil {
		t.Fatalf("GetMediaFileSegments failed: %v", err)
	}
	if len(segs) != 2 || segs[0].Type != "intro" || segs[1].Type != "credits" {
		t.Fatalf("unexpected segments: %+v", segs)
	}

	// Saving credits via SaveMediaFileSegment must keep media_files.credits_* synced
	credits, err := d.GetMediaFileCredits(ctx, mf.ID)
	if err != nil || credits == nil || credits.StartSeconds == nil || *credits.StartSeconds != 2500 {
		t.Fatalf("expected synced credits=2500, got %+v err=%v", credits, err)
	}

	if err := d.ClearMediaFileSegments(ctx, mf.ID); err != nil {
		t.Fatalf("ClearMediaFileSegments failed: %v", err)
	}
	segsAfter, err := d.GetMediaFileSegments(ctx, mf.ID)
	if err != nil || len(segsAfter) != 0 {
		t.Fatalf("expected 0 segments after clear, got %+v err=%v", segsAfter, err)
	}
}
