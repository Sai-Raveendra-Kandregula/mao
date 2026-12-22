package db

import (
	"context"
	"database/sql"
)

// MediaFileCredits stores cached credits boundary timestamps for a media file.
type MediaFileCredits struct {
	StartSeconds *float64
	EndSeconds   *float64
	Source       string
}

// GetMediaFileCredits returns cached credits timestamps for mediaFileID, or nil if not yet evaluated.
func (d *DB) GetMediaFileCredits(ctx context.Context, mediaFileID int) (*MediaFileCredits, error) {
	var startSec, endSec sql.NullFloat64
	var source sql.NullString
	err := d.conn.QueryRowContext(ctx, `
		SELECT credits_start_seconds, credits_end_seconds, credits_source
		FROM media_files
		WHERE id = ?
	`, mediaFileID).Scan(&startSec, &endSec, &source)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !source.Valid || source.String == "" {
		return nil, nil
	}

	res := &MediaFileCredits{Source: source.String}
	if startSec.Valid {
		v := startSec.Float64
		res.StartSeconds = &v
	}
	if endSec.Valid {
		v := endSec.Float64
		res.EndSeconds = &v
	}
	return res, nil
}

// SaveMediaFileCredits persists detected credits timestamps (or "none" when evaluated with no match).
func (d *DB) SaveMediaFileCredits(ctx context.Context, mediaFileID int, startSec, endSec *float64, source string) error {
	_, err := d.conn.ExecContext(ctx, `
		UPDATE media_files
		SET credits_start_seconds = ?, credits_end_seconds = ?, credits_source = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, startSec, endSec, source, mediaFileID)
	return err
}

// ClearMediaFileCredits resets cached credits timestamps so detection can run again.
func (d *DB) ClearMediaFileCredits(ctx context.Context, mediaFileID int) error {
	_, err := d.conn.ExecContext(ctx, `
		UPDATE media_files
		SET credits_start_seconds = NULL, credits_end_seconds = NULL, credits_source = NULL, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, mediaFileID)
	return err
}

// IsWatchCompleted reports whether playback at positionSeconds counts as completed:
// if the media file has a known credits start timestamp, completion is triggered once
// positionSeconds reaches credits_start_seconds; otherwise it falls back to the
// configured completion_threshold_percent against durationSeconds.
func (d *DB) IsWatchCompleted(ctx context.Context, mediaFileID *int, positionSeconds, durationSeconds int) bool {
	if mediaFileID != nil && *mediaFileID > 0 {
		if credits, err := d.GetMediaFileCredits(ctx, *mediaFileID); err == nil && credits != nil && credits.StartSeconds != nil && *credits.StartSeconds > 0 {
			return float64(positionSeconds) >= *credits.StartSeconds
		}
	}
	if durationSeconds <= 0 {
		return false
	}
	threshold := d.GetCompletionThreshold(ctx)
	return (positionSeconds*100)/durationSeconds >= threshold
}
