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

// MediaFileSegment stores a skip/chapter boundary segment (e.g. intro, credits, recap, preview)
// for a movie or TV episode media file.
type MediaFileSegment struct {
	Type         string
	StartSeconds *float64
	EndSeconds   *float64
	Source       string
}

// GetMediaFileSegments returns all persisted skip segments for mediaFileID ordered by start_seconds.
func (d *DB) GetMediaFileSegments(ctx context.Context, mediaFileID int) ([]MediaFileSegment, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT segment_type, start_seconds, end_seconds, source
		FROM media_segments
		WHERE media_file_id = ?
		ORDER BY COALESCE(start_seconds, 0) ASC, segment_type ASC
	`, mediaFileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var segments []MediaFileSegment
	for rows.Next() {
		var seg MediaFileSegment
		var startSec, endSec sql.NullFloat64
		if err := rows.Scan(&seg.Type, &startSec, &endSec, &seg.Source); err != nil {
			return nil, err
		}
		if startSec.Valid {
			v := startSec.Float64
			seg.StartSeconds = &v
		}
		if endSec.Valid {
			v := endSec.Float64
			seg.EndSeconds = &v
		}
		segments = append(segments, seg)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return segments, nil
}

// SaveMediaFileSegment persists or clears a segment in media_segments, preserving nil bounds.
// When both startSec and endSec are nil, the segment is deleted.
// When segmentType is "credits", it also updates media_files.credits_* for backwards compatibility.
func (d *DB) SaveMediaFileSegment(ctx context.Context, mediaFileID int, segmentType string, startSec, endSec *float64, source string) error {
	if startSec == nil && endSec == nil {
		if _, err := d.conn.ExecContext(ctx, `
			DELETE FROM media_segments WHERE media_file_id = ? AND segment_type = ?
		`, mediaFileID, segmentType); err != nil {
			return err
		}
	} else {
		if _, err := d.conn.ExecContext(ctx, `
			INSERT INTO media_segments (media_file_id, segment_type, start_seconds, end_seconds, source, updated_at)
			VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
			ON CONFLICT(media_file_id, segment_type) DO UPDATE SET
				start_seconds = excluded.start_seconds,
				end_seconds = excluded.end_seconds,
				source = excluded.source,
				updated_at = CURRENT_TIMESTAMP
		`, mediaFileID, segmentType, startSec, endSec, source); err != nil {
			return err
		}
	}

	if segmentType == "credits" {
		return d.SaveMediaFileCredits(ctx, mediaFileID, startSec, endSec, source)
	}
	return nil
}

// ClearMediaFileSegments resets all cached segments and credits columns so detection can run again.
func (d *DB) ClearMediaFileSegments(ctx context.Context, mediaFileID int) error {
	if _, err := d.conn.ExecContext(ctx, `DELETE FROM media_segments WHERE media_file_id = ?`, mediaFileID); err != nil {
		return err
	}
	return d.ClearMediaFileCredits(ctx, mediaFileID)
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
