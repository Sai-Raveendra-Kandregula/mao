package db

import (
	"context"
	"path/filepath"
	"testing"

	"mao/internal/auth"
)

func TestActivityLogsAndStatsOverview(t *testing.T) {
	ctx := context.Background()
	d, err := Open(filepath.Join(t.TempDir(), "activity_test.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer d.Close()

	passHash, _ := auth.HashPassword("pw")
	u, prof, err := d.CreateAdminSetup(ctx, "Mao", "admin", passHash, "Main", nil)
	if err != nil {
		t.Fatalf("CreateAdminSetup: %v", err)
	}

	if err := d.SaveMovie(ctx, 42, map[string]interface{}{
		"id":           42,
		"title":        "Inception",
		"overview":     "",
		"release_date": "2010-07-16",
		"images": map[string]interface{}{
			"poster_url": "/images/movies/42/poster.jpg",
		},
	}); err != nil {
		t.Fatalf("SaveMovie: %v", err)
	}

	// Seek jump to 1800s should not inflate watched_seconds; subsequent 10s + 15s ticks should accumulate 25s.
	if err := d.SaveWatchProgress(ctx, prof.ID, 42, nil, nil, nil, 1800, 3600, false); err != nil {
		t.Fatalf("SaveWatchProgress seek: %v", err)
	}
	if err := d.SaveWatchProgress(ctx, prof.ID, 42, nil, nil, nil, 1810, 3600, false); err != nil {
		t.Fatalf("SaveWatchProgress tick 1: %v", err)
	}
	if err := d.SaveWatchProgress(ctx, prof.ID, 42, nil, nil, nil, 1825, 3600, false); err != nil {
		t.Fatalf("SaveWatchProgress tick 2: %v", err)
	}

	movieID := 42
	movieTitle := "Inception"
	ua := "Mozilla/5.0 (Windows NT 10.0) Edg/131.0"
	details := "MEDIA_ERR_DECODE"

	_ = d.RecordActivityLog(ctx, ActivityLogEntry{
		EventType: "logged_in",
		UserID:    &u.ID,
		Username:  &u.Username,
		UserAgent: &ua,
	})
	_ = d.RecordActivityLog(ctx, ActivityLogEntry{
		EventType:   "started_playing",
		UserID:      &u.ID,
		Username:    &u.Username,
		ProfileID:   &prof.ID,
		ProfileName: &prof.Name,
		MovieID:     &movieID,
		MovieTitle:  &movieTitle,
		UserAgent:   &ua,
	})
	_ = d.RecordActivityLog(ctx, ActivityLogEntry{
		EventType:   "playback_error",
		UserID:      &u.ID,
		Username:    &u.Username,
		ProfileID:   &prof.ID,
		ProfileName: &prof.Name,
		MovieID:     &movieID,
		MovieTitle:  &movieTitle,
		UserAgent:   &ua,
		Details:     &details,
	})

	summary, stats, logs, totalLogs, err := d.GetActivityOverview(ctx, "", 50, 0)
	if err != nil {
		t.Fatalf("GetActivityOverview: %v", err)
	}
	if summary.TotalPlays != 1 || summary.TotalWatchSeconds != 25 || summary.UniqueTitles != 1 || summary.ErrorCount != 1 {
		t.Fatalf("unexpected summary: %+v", summary)
	}
	if len(stats) != 1 || stats[0].Title != "Inception" || stats[0].ErrorCount != 1 {
		t.Fatalf("unexpected title stats: %+v", stats)
	}
	if totalLogs != 3 || len(logs) != 3 {
		t.Fatalf("expected 3 logs, got total=%d len=%d", totalLogs, len(logs))
	}

	_, _, errLogs, errTotal, err := d.GetActivityOverview(ctx, "playback_error", 50, 0)
	if err != nil {
		t.Fatalf("GetActivityOverview filtered: %v", err)
	}
	if errTotal != 1 || len(errLogs) != 1 || errLogs[0].EventType != "playback_error" {
		t.Fatalf("expected 1 playback_error log, got total=%d logs=%+v", errTotal, errLogs)
	}
}
