package db

import (
	"context"
	"database/sql"
	"strconv"
	"time"
)

type ActivityLogEntry struct {
	ID          int
	EventType   string
	UserID      *int
	Username    *string
	ProfileID   *int
	ProfileName *string
	MovieID     *int
	MovieTitle  *string
	MediaFileID *int
	UserAgent   *string
	IPAddress   *string
	Details     *string
	CreatedAt   time.Time
}

type ActivitySummaryRow struct {
	TotalPlays        int
	CompletedPlays    int
	TotalWatchSeconds int
	UniqueTitles      int
	ErrorCount        int
}

type TitlePlaybackStatRow struct {
	MovieID           int
	Title             string
	PosterURL         *string
	ReleaseYear       *int
	PlayCount         int
	CompletedCount    int
	TotalWatchSeconds int
	ErrorCount        int
	LastPlayedAt      *time.Time
}

func (d *DB) RecordActivityLog(ctx context.Context, entry ActivityLogEntry) error {
	_, err := d.conn.ExecContext(ctx, `
		INSERT INTO activity_logs (
			event_type, user_id, username, profile_id, profile_name,
			movie_id, movie_title, media_file_id, user_agent, ip_address, details
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		entry.EventType,
		entry.UserID,
		entry.Username,
		entry.ProfileID,
		entry.ProfileName,
		entry.MovieID,
		entry.MovieTitle,
		entry.MediaFileID,
		entry.UserAgent,
		entry.IPAddress,
		entry.Details,
	)
	return err
}

func (d *DB) GetActivityOverview(ctx context.Context, eventType string, limit, offset int) (*ActivitySummaryRow, []TitlePlaybackStatRow, []ActivityLogEntry, int, error) {
	if limit <= 0 || limit > 250 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}

	var summary ActivitySummaryRow
	if err := d.conn.QueryRowContext(ctx, `
		SELECT
			COUNT(*),
			COALESCE(SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(watched_seconds), 0),
			COUNT(DISTINCT movie_id)
		FROM watch_history
	`).Scan(
		&summary.TotalPlays,
		&summary.CompletedPlays,
		&summary.TotalWatchSeconds,
		&summary.UniqueTitles,
	); err != nil {
		return nil, nil, nil, 0, err
	}

	if err := d.conn.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM activity_logs WHERE event_type = 'playback_error'
	`).Scan(&summary.ErrorCount); err != nil {
		return nil, nil, nil, 0, err
	}

	statRows, err := d.conn.QueryContext(ctx, `
		SELECT
			wh.movie_id,
			COALESCE(NULLIF(m.title, ''), 'Movie #' || wh.movie_id) AS title,
			m.data->'images'->>'poster_url' AS poster_url,
			m.release_date,
			COUNT(*) AS play_count,
			COALESCE(SUM(CASE WHEN wh.completed = 1 THEN 1 ELSE 0 END), 0) AS completed_count,
			COALESCE(SUM(wh.watched_seconds), 0) AS total_watch_seconds,
			COALESCE((SELECT COUNT(*) FROM activity_logs al WHERE al.movie_id = wh.movie_id AND al.event_type = 'playback_error'), 0) AS error_count,
			MAX(wh.last_watched_at) AS last_played_at
		FROM watch_history wh
		LEFT JOIN movies m ON m.id = wh.movie_id
		GROUP BY wh.movie_id
		ORDER BY play_count DESC, last_played_at DESC
		LIMIT 50
	`)
	if err != nil {
		return nil, nil, nil, 0, err
	}
	defer statRows.Close()

	titleStats := make([]TitlePlaybackStatRow, 0)
	for statRows.Next() {
		var row TitlePlaybackStatRow
		var posterURL, releaseDate, lastPlayed sql.NullString
		if err := statRows.Scan(
			&row.MovieID,
			&row.Title,
			&posterURL,
			&releaseDate,
			&row.PlayCount,
			&row.CompletedCount,
			&row.TotalWatchSeconds,
			&row.ErrorCount,
			&lastPlayed,
		); err != nil {
			return nil, nil, nil, 0, err
		}
		row.PosterURL = nullStrPtr(posterURL)
		if releaseDate.Valid && len(releaseDate.String) >= 4 {
			if yr, convErr := strconv.Atoi(releaseDate.String[:4]); convErr == nil {
				row.ReleaseYear = &yr
			}
		}
		if lastPlayed.Valid && lastPlayed.String != "" {
			if t := parseSQLiteTime(lastPlayed.String); !t.IsZero() {
				row.LastPlayedAt = &t
			}
		}
		titleStats = append(titleStats, row)
	}
	if err := statRows.Err(); err != nil {
		return nil, nil, nil, 0, err
	}

	var totalLogs int
	if eventType != "" {
		if err := d.conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM activity_logs WHERE event_type = ?`, eventType).Scan(&totalLogs); err != nil {
			return nil, nil, nil, 0, err
		}
	} else {
		if err := d.conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM activity_logs`).Scan(&totalLogs); err != nil {
			return nil, nil, nil, 0, err
		}
	}

	var logRows *sql.Rows
	if eventType != "" {
		logRows, err = d.conn.QueryContext(ctx, `
			SELECT id, event_type, user_id, username, profile_id, profile_name,
			       movie_id, movie_title, media_file_id, user_agent, ip_address, details, created_at
			FROM activity_logs
			WHERE event_type = ?
			ORDER BY id DESC
			LIMIT ? OFFSET ?
		`, eventType, limit, offset)
	} else {
		logRows, err = d.conn.QueryContext(ctx, `
			SELECT id, event_type, user_id, username, profile_id, profile_name,
			       movie_id, movie_title, media_file_id, user_agent, ip_address, details, created_at
			FROM activity_logs
			ORDER BY id DESC
			LIMIT ? OFFSET ?
		`, limit, offset)
	}
	if err != nil {
		return nil, nil, nil, 0, err
	}
	defer logRows.Close()

	logs := make([]ActivityLogEntry, 0)
	for logRows.Next() {
		var entry ActivityLogEntry
		var userID, profileID, movieID, mediaFileID sql.NullInt64
		var username, profileName, movieTitle, userAgent, ipAddress, details sql.NullString
		var createdAt string

		if err := logRows.Scan(
			&entry.ID,
			&entry.EventType,
			&userID,
			&username,
			&profileID,
			&profileName,
			&movieID,
			&movieTitle,
			&mediaFileID,
			&userAgent,
			&ipAddress,
			&details,
			&createdAt,
		); err != nil {
			return nil, nil, nil, 0, err
		}
		entry.UserID = nullIntPtr(userID)
		entry.Username = nullStrPtr(username)
		entry.ProfileID = nullIntPtr(profileID)
		entry.ProfileName = nullStrPtr(profileName)
		entry.MovieID = nullIntPtr(movieID)
		entry.MovieTitle = nullStrPtr(movieTitle)
		entry.MediaFileID = nullIntPtr(mediaFileID)
		entry.UserAgent = nullStrPtr(userAgent)
		entry.IPAddress = nullStrPtr(ipAddress)
		entry.Details = nullStrPtr(details)
		entry.CreatedAt = parseSQLiteTime(createdAt)
		logs = append(logs, entry)
	}
	if err := logRows.Err(); err != nil {
		return nil, nil, nil, 0, err
	}

	return &summary, titleStats, logs, totalLogs, nil
}

func nullIntPtr(ni sql.NullInt64) *int {
	if !ni.Valid {
		return nil
	}
	v := int(ni.Int64)
	return &v
}
