package db

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
)

const (
	WatchlistItemTypeTitle = "title"
	WatchlistItemTypeShow  = "show"
)

func normalizeWatchlistItemType(itemType string) (string, error) {
	norm := strings.TrimSpace(strings.ToLower(itemType))
	if norm == "" {
		return WatchlistItemTypeTitle, nil
	}
	switch norm {
	case WatchlistItemTypeTitle, WatchlistItemTypeShow:
		return norm, nil
	default:
		return "", fmt.Errorf("invalid watchlist item_type %q", itemType)
	}
}

// AddToWatchlist inserts or refreshes a watchlist item for the given profile.
// When itemType is empty it defaults to "title".
func (d *DB) AddToWatchlist(ctx context.Context, profileID int, itemType string, itemID int) error {
	normType, err := normalizeWatchlistItemType(itemType)
	if err != nil {
		return err
	}
	_, err = d.conn.ExecContext(ctx, `
		INSERT INTO profile_watchlist (profile_id, item_type, item_id, created_at)
		VALUES (?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(profile_id, item_type, item_id) DO NOTHING
	`, profileID, normType, itemID)
	return err
}

// RemoveFromWatchlist deletes a watchlist item for the given profile.
func (d *DB) RemoveFromWatchlist(ctx context.Context, profileID int, itemType string, itemID int) error {
	normType, err := normalizeWatchlistItemType(itemType)
	if err != nil {
		return err
	}
	_, err = d.conn.ExecContext(ctx, `
		DELETE FROM profile_watchlist
		WHERE profile_id = ? AND item_type = ? AND item_id = ?
	`, profileID, normType, itemID)
	return err
}

// IsInWatchlist reports whether an item is in the profile's watchlist.
func (d *DB) IsInWatchlist(ctx context.Context, profileID int, itemType string, itemID int) (bool, error) {
	normType, err := normalizeWatchlistItemType(itemType)
	if err != nil {
		return false, err
	}
	var exists int
	err = d.conn.QueryRowContext(ctx, `
		SELECT 1
		FROM profile_watchlist
		WHERE profile_id = ? AND item_type = ? AND item_id = ?
		LIMIT 1
	`, profileID, normType, itemID).Scan(&exists)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// ListWatchlistMovies returns movie summaries on the profile's watchlist ordered most-recently-added first.
func (d *DB) ListWatchlistMovies(ctx context.Context, profileID int, limit, offset int) ([]MovieSummaryRow, error) {
	if limit <= 0 {
		limit = 25
	}
	if offset < 0 {
		offset = 0
	}

	rows, err := d.conn.QueryContext(ctx, `
		SELECT m.id, COALESCE(m.title, ''), COALESCE(m.overview, ''), COALESCE(m.release_date, ''), COALESCE(m.data->>'vote_average', 0), m.data->'images'
		FROM profile_watchlist pw
		JOIN movies m ON m.id = pw.item_id
		WHERE pw.profile_id = ? AND pw.item_type = 'title'
		ORDER BY pw.created_at DESC, pw.item_id DESC
		LIMIT ? OFFSET ?
	`, profileID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []MovieSummaryRow
	for rows.Next() {
		var r MovieSummaryRow
		var voteAvg sql.NullFloat64
		var imagesJSON sql.NullString
		if err := rows.Scan(&r.ID, &r.Title, &r.Overview, &r.ReleaseDate, &voteAvg, &imagesJSON); err != nil {
			return nil, err
		}
		if voteAvg.Valid {
			r.VoteAverage = voteAvg.Float64
		}
		if imagesJSON.Valid {
			r.ImagesJSON = imagesJSON.String
		}
		results = append(results, r)
	}
	return results, rows.Err()
}

// ListWatchlistShows returns show summaries on the profile's watchlist ordered most-recently-added first.
func (d *DB) ListWatchlistShows(ctx context.Context, profileID int) ([]ShowSummaryRow, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT s.id, COALESCE(s.name, ''), COALESCE(s.overview, ''), COALESCE(s.first_air_date, ''), COALESCE(s.data->>'vote_average', 0), COALESCE(s.data->>'poster_path', ''), COALESCE(s.data->>'backdrop_path', ''), s.data->'images'
		FROM profile_watchlist pw
		JOIN shows s ON s.id = pw.item_id
		WHERE pw.profile_id = ? AND pw.item_type = 'show'
		ORDER BY pw.created_at DESC, pw.item_id DESC
	`, profileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []ShowSummaryRow
	for rows.Next() {
		var r ShowSummaryRow
		var voteAvg sql.NullFloat64
		var imagesJSON sql.NullString
		if err := rows.Scan(&r.ID, &r.Name, &r.Overview, &r.FirstAirDate, &voteAvg, &r.PosterPath, &r.BackdropPath, &imagesJSON); err != nil {
			return nil, err
		}
		if voteAvg.Valid {
			r.VoteAverage = voteAvg.Float64
		}
		if imagesJSON.Valid {
			r.ImagesJSON = imagesJSON.String
		}
		results = append(results, r)
	}
	return results, rows.Err()
}
