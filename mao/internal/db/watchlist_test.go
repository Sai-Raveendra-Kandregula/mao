package db

import (
	"context"
	"path/filepath"
	"testing"
)

func TestWatchlistCRUDAndProfileIsolation(t *testing.T) {
	d, err := Open(filepath.Join(t.TempDir(), "test_watchlist.db"))
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer d.Close()
	ctx := context.Background()

	_, p1, err := d.CreateAdminSetup(ctx, "TestServer", "wluser", "hash", "Profile One", nil)
	if err != nil {
		t.Fatalf("CreateAdminSetup failed: %v", err)
	}
	p2, err := d.CreateProfile(ctx, "Profile Two", "#000000", "user", false, nil)
	if err != nil {
		t.Fatalf("CreateProfile 2 failed: %v", err)
	}

	if err := d.SaveMovie(ctx, 101, map[string]any{
		"id":           101,
		"title":        "Movie A",
		"overview":     "Overview",
		"release_date": "2024-01-01",
		"vote_average": 7.5,
		"images":       map[string]any{},
	}); err != nil {
		t.Fatalf("SaveMovie 101 failed: %v", err)
	}
	if err := d.SaveMovie(ctx, 102, map[string]any{
		"id":           102,
		"title":        "Movie B",
		"overview":     "Overview",
		"release_date": "2024-02-01",
		"vote_average": 8.1,
		"images":       map[string]any{},
	}); err != nil {
		t.Fatalf("SaveMovie 102 failed: %v", err)
	}

	// Default itemType ("") maps to "title"
	if err := d.AddToWatchlist(ctx, p1.ID, "", 101); err != nil {
		t.Fatalf("AddToWatchlist failed: %v", err)
	}
	if err := d.AddToWatchlist(ctx, p1.ID, WatchlistItemTypeTitle, 102); err != nil {
		t.Fatalf("AddToWatchlist 102 failed: %v", err)
	}

	in1, err := d.IsInWatchlist(ctx, p1.ID, "", 101)
	if err != nil || !in1 {
		t.Fatalf("expected movie 101 in p1 watchlist, got in=%v err=%v", in1, err)
	}
	in2, err := d.IsInWatchlist(ctx, p2.ID, WatchlistItemTypeTitle, 101)
	if err != nil || in2 {
		t.Fatalf("expected movie 101 NOT in p2 watchlist, got in=%v err=%v", in2, err)
	}

	list1, err := d.ListWatchlistMovies(ctx, p1.ID, 10, 0)
	if err != nil {
		t.Fatalf("ListWatchlistMovies failed: %v", err)
	}
	if len(list1) != 2 {
		t.Fatalf("expected 2 watchlist items for p1, got %d", len(list1))
	}

	if err := d.RemoveFromWatchlist(ctx, p1.ID, "", 101); err != nil {
		t.Fatalf("RemoveFromWatchlist failed: %v", err)
	}
	in1After, err := d.IsInWatchlist(ctx, p1.ID, "", 101)
	if err != nil || in1After {
		t.Fatalf("expected movie 101 removed from p1 watchlist, got in=%v err=%v", in1After, err)
	}
}
