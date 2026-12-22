package db

import (
	"context"
	"database/sql"
	"strings"
)

// UpdateMediaFileVersionLabel sets or clears the custom version label for a media file.
func (d *DB) UpdateMediaFileVersionLabel(ctx context.Context, mediaFileID int, label *string) error {
	var val sql.NullString
	if label != nil {
		trimmed := strings.TrimSpace(*label)
		if trimmed != "" {
			val = sql.NullString{String: trimmed, Valid: true}
		}
	}
	_, err := d.conn.ExecContext(ctx, `
		UPDATE media_files
		SET version_label = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, val, mediaFileID)
	return err
}

// GetMediaFileVersionLabels returns a map of mediaFileID -> custom label for the given IDs.
func (d *DB) GetMediaFileVersionLabels(ctx context.Context, ids []int) (map[int]string, error) {
	out := make(map[int]string)
	if len(ids) == 0 {
		return out, nil
	}
	placeholders := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		placeholders[i] = "?"
		args[i] = id
	}
	query := `SELECT id, version_label FROM media_files WHERE id IN (` + strings.Join(placeholders, ",") + `) AND version_label IS NOT NULL AND version_label != ''`
	rows, err := d.conn.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var id int
		var label string
		if err := rows.Scan(&id, &label); err != nil {
			return nil, err
		}
		out[id] = label
	}
	return out, rows.Err()
}
