package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

type Show struct {
	ID           int             `json:"id"`
	Name         string          `json:"name"`
	Overview     string          `json:"overview"`
	FirstAirDate string          `json:"first_air_date"`
	Data         json.RawMessage `json:"data"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

type ShowSummaryRow struct {
	ID           int     `json:"id"`
	Name         string  `json:"name"`
	Overview     string  `json:"overview"`
	FirstAirDate string  `json:"first_air_date"`
	VoteAverage  float64 `json:"vote_average"`
	PosterPath   string  `json:"poster_path"`
	BackdropPath string  `json:"backdrop_path"`
	ImagesJSON   string  `json:"images_json,omitempty"`
}

type Season struct {
	ID           int             `json:"id"`
	ShowID       int             `json:"show_id"`
	SeasonNumber int             `json:"season_number"`
	Name         string          `json:"name"`
	Overview     string          `json:"overview"`
	PosterPath   string          `json:"poster_path"`
	AirDate      string          `json:"air_date"`
	EpisodeCount int             `json:"episode_count"`
	Data         json.RawMessage `json:"data,omitempty"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

type Episode struct {
	ID            int             `json:"id"`
	ShowID        int             `json:"show_id"`
	SeasonID      int             `json:"season_id"`
	SeasonNumber  int             `json:"season_number"`
	EpisodeNumber int             `json:"episode_number"`
	Name          string          `json:"name"`
	Overview      string          `json:"overview"`
	StillPath     string          `json:"still_path"`
	AirDate       string          `json:"air_date"`
	Runtime       int             `json:"runtime"`
	Data          json.RawMessage `json:"data,omitempty"`
	CreatedAt     time.Time       `json:"created_at"`
	UpdatedAt     time.Time       `json:"updated_at"`
}

type ShowNextUp struct {
	Show            ShowSummaryRow `json:"show"`
	Episode         Episode        `json:"episode"`
	MediaFileID     *int           `json:"media_file_id,omitempty"`
	PositionSeconds int            `json:"position_seconds"`
	DurationSeconds int            `json:"duration_seconds"`
	UpdatedAt       *time.Time     `json:"updated_at,omitempty"`
}

// UpsertShow inserts or updates a show's TMDB JSON and indexes its cast/crew in show_people.
func (d *DB) UpsertShow(ctx context.Context, id int, data json.RawMessage) error {
	tx, err := d.conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO shows (id, data, updated_at)
		VALUES (?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			data = excluded.data,
			updated_at = CURRENT_TIMESTAMP
	`, id, string(data)); err != nil {
		return fmt.Errorf("upsert show %d: %w", id, err)
	}

	if _, err := tx.ExecContext(ctx, `DELETE FROM show_people WHERE show_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT OR IGNORE INTO show_people (show_id, person_id, role_type)
		SELECT s.id, CAST(j.value->>'id' AS INTEGER), 'cast'
		FROM shows s, json_each(COALESCE(s.cast_json, '[]')) j
		WHERE s.id = ? AND j.value->>'id' IS NOT NULL
	`, id); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT OR IGNORE INTO show_people (show_id, person_id, role_type)
		SELECT s.id, CAST(j.value->>'id' AS INTEGER), 'crew'
		FROM shows s, json_each(COALESCE(s.crew_json, '[]')) j
		WHERE s.id = ? AND j.value->>'id' IS NOT NULL
	`, id); err != nil {
		return err
	}

	return tx.Commit()
}

func (d *DB) GetShow(ctx context.Context, id int) (*Show, error) {
	var s Show
	var dataStr string
	err := d.conn.QueryRowContext(ctx, `
		SELECT id, COALESCE(name, ''), COALESCE(overview, ''), COALESCE(first_air_date, ''), data, created_at, updated_at
		FROM shows WHERE id = ?
	`, id).Scan(&s.ID, &s.Name, &s.Overview, &s.FirstAirDate, &dataStr, &s.CreatedAt, &s.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	s.Data = json.RawMessage(dataStr)
	return &s, nil
}

func (d *DB) DeleteShow(ctx context.Context, id int) error {
	_, err := d.conn.ExecContext(ctx, `DELETE FROM shows WHERE id = ?`, id)
	return err
}

func (d *DB) ListShows(ctx context.Context) ([]ShowSummaryRow, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT DISTINCT s.id, COALESCE(s.name, ''), COALESCE(s.overview, ''), COALESCE(s.first_air_date, ''),
		       COALESCE(s.data->>'vote_average', 0), COALESCE(s.data->>'poster_path', ''), COALESCE(s.data->>'backdrop_path', ''), s.data->'images'
		FROM shows s
		JOIN episodes e ON e.show_id = s.id
		JOIN media_files mf ON mf.episode_id = e.id
		ORDER BY s.name ASC
	`)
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

func (d *DB) ListSearchableShows(ctx context.Context) ([]ShowSummaryRow, error) {
	return d.ListShows(ctx)
}

func (d *DB) UpsertSeason(ctx context.Context, s *Season) (int, error) {
	var dataStr *string
	if len(s.Data) > 0 {
		str := string(s.Data)
		dataStr = &str
	}
	var id int
	err := d.conn.QueryRowContext(ctx, `
		INSERT INTO seasons (show_id, season_number, name, overview, poster_path, air_date, episode_count, data, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(show_id, season_number) DO UPDATE SET
			name = excluded.name,
			overview = excluded.overview,
			poster_path = excluded.poster_path,
			air_date = excluded.air_date,
			episode_count = excluded.episode_count,
			data = excluded.data,
			updated_at = CURRENT_TIMESTAMP
		RETURNING id
	`, s.ShowID, s.SeasonNumber, s.Name, s.Overview, s.PosterPath, s.AirDate, s.EpisodeCount, dataStr).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("upsert season (%d, %d): %w", s.ShowID, s.SeasonNumber, err)
	}
	s.ID = id
	return id, nil
}

func (d *DB) ListSeasonsByShow(ctx context.Context, showID int) ([]Season, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT id, show_id, season_number, COALESCE(name, ''), COALESCE(overview, ''), COALESCE(poster_path, ''),
		       COALESCE(air_date, ''), episode_count, data, created_at, updated_at
		FROM seasons
		WHERE show_id = ?
		ORDER BY season_number ASC
	`, showID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Season
	for rows.Next() {
		var s Season
		var dataStr sql.NullString
		if err := rows.Scan(&s.ID, &s.ShowID, &s.SeasonNumber, &s.Name, &s.Overview, &s.PosterPath, &s.AirDate, &s.EpisodeCount, &dataStr, &s.CreatedAt, &s.UpdatedAt); err != nil {
			return nil, err
		}
		if dataStr.Valid {
			s.Data = json.RawMessage(dataStr.String)
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func (d *DB) UpsertEpisode(ctx context.Context, ep *Episode) (int, error) {
	var dataStr *string
	if len(ep.Data) > 0 {
		str := string(ep.Data)
		dataStr = &str
	}
	var id int
	err := d.conn.QueryRowContext(ctx, `
		INSERT INTO episodes (show_id, season_id, season_number, episode_number, name, overview, still_path, air_date, runtime, data, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(show_id, season_number, episode_number) DO UPDATE SET
			season_id = excluded.season_id,
			name = excluded.name,
			overview = excluded.overview,
			still_path = excluded.still_path,
			air_date = excluded.air_date,
			runtime = excluded.runtime,
			data = excluded.data,
			updated_at = CURRENT_TIMESTAMP
		RETURNING id
	`, ep.ShowID, ep.SeasonID, ep.SeasonNumber, ep.EpisodeNumber, ep.Name, ep.Overview, ep.StillPath, ep.AirDate, ep.Runtime, dataStr).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("upsert episode (%d, S%02dE%02d): %w", ep.ShowID, ep.SeasonNumber, ep.EpisodeNumber, err)
	}
	ep.ID = id
	return id, nil
}

func (d *DB) GetEpisode(ctx context.Context, id int) (*Episode, error) {
	var ep Episode
	var dataStr sql.NullString
	err := d.conn.QueryRowContext(ctx, `
		SELECT id, show_id, season_id, season_number, episode_number, COALESCE(name, ''), COALESCE(overview, ''),
		       COALESCE(still_path, ''), COALESCE(air_date, ''), runtime, data, created_at, updated_at
		FROM episodes WHERE id = ?
	`, id).Scan(&ep.ID, &ep.ShowID, &ep.SeasonID, &ep.SeasonNumber, &ep.EpisodeNumber, &ep.Name, &ep.Overview, &ep.StillPath, &ep.AirDate, &ep.Runtime, &dataStr, &ep.CreatedAt, &ep.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if dataStr.Valid {
		ep.Data = json.RawMessage(dataStr.String)
	}
	return &ep, nil
}

func (d *DB) GetEpisodeByNumber(ctx context.Context, showID, seasonNumber, episodeNumber int) (*Episode, error) {
	var ep Episode
	var dataStr sql.NullString
	err := d.conn.QueryRowContext(ctx, `
		SELECT id, show_id, season_id, season_number, episode_number, COALESCE(name, ''), COALESCE(overview, ''),
		       COALESCE(still_path, ''), COALESCE(air_date, ''), runtime, data, created_at, updated_at
		FROM episodes WHERE show_id = ? AND season_number = ? AND episode_number = ?
	`, showID, seasonNumber, episodeNumber).Scan(&ep.ID, &ep.ShowID, &ep.SeasonID, &ep.SeasonNumber, &ep.EpisodeNumber, &ep.Name, &ep.Overview, &ep.StillPath, &ep.AirDate, &ep.Runtime, &dataStr, &ep.CreatedAt, &ep.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if dataStr.Valid {
		ep.Data = json.RawMessage(dataStr.String)
	}
	return &ep, nil
}

func (d *DB) ListEpisodesBySeason(ctx context.Context, showID, seasonNumber int) ([]Episode, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT id, show_id, season_id, season_number, episode_number, COALESCE(name, ''), COALESCE(overview, ''),
		       COALESCE(still_path, ''), COALESCE(air_date, ''), runtime, data, created_at, updated_at
		FROM episodes
		WHERE show_id = ? AND season_number = ?
		ORDER BY episode_number ASC
	`, showID, seasonNumber)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Episode
	for rows.Next() {
		var ep Episode
		var dataStr sql.NullString
		if err := rows.Scan(&ep.ID, &ep.ShowID, &ep.SeasonID, &ep.SeasonNumber, &ep.EpisodeNumber, &ep.Name, &ep.Overview, &ep.StillPath, &ep.AirDate, &ep.Runtime, &dataStr, &ep.CreatedAt, &ep.UpdatedAt); err != nil {
			return nil, err
		}
		if dataStr.Valid {
			ep.Data = json.RawMessage(dataStr.String)
		}
		out = append(out, ep)
	}
	return out, rows.Err()
}

func (d *DB) UpsertEpisodeWatchProgress(ctx context.Context, profileID, episodeID int, mediaFileID, audioTrackID, subtitleTrackID *int, positionSeconds, durationSeconds int, completed bool) error {
	_, err := d.conn.ExecContext(ctx, `
		INSERT INTO episode_watch_progress (
			profile_id, episode_id, media_file_id, audio_track_id, subtitle_track_id,
			position_seconds, duration_seconds, completed, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(profile_id, episode_id) DO UPDATE SET
			media_file_id = COALESCE(excluded.media_file_id, episode_watch_progress.media_file_id),
			audio_track_id = COALESCE(excluded.audio_track_id, episode_watch_progress.audio_track_id),
			subtitle_track_id = COALESCE(excluded.subtitle_track_id, episode_watch_progress.subtitle_track_id),
			position_seconds = excluded.position_seconds,
			duration_seconds = excluded.duration_seconds,
			completed = excluded.completed,
			updated_at = CURRENT_TIMESTAMP
	`, profileID, episodeID, mediaFileID, audioTrackID, subtitleTrackID, positionSeconds, durationSeconds, completed)
	return err
}

type EpisodeWatchProgress struct {
	ProfileID       int
	EpisodeID       int
	MediaFileID     *int
	AudioTrackID    *int
	SubtitleTrackID *int
	PositionSeconds int
	DurationSeconds int
	Completed       bool
	UpdatedAt       time.Time
}

func (d *DB) GetEpisodeWatchProgress(ctx context.Context, profileID, episodeID int) (*EpisodeWatchProgress, error) {
	var (
		p      EpisodeWatchProgress
		mfID   sql.NullInt64
		audID  sql.NullInt64
		subID  sql.NullInt64
	)
	err := d.conn.QueryRowContext(ctx, `
		SELECT profile_id, episode_id, media_file_id, audio_track_id, subtitle_track_id,
		       position_seconds, duration_seconds, completed, updated_at
		FROM episode_watch_progress
		WHERE profile_id = ? AND episode_id = ?
	`, profileID, episodeID).Scan(
		&p.ProfileID, &p.EpisodeID, &mfID, &audID, &subID,
		&p.PositionSeconds, &p.DurationSeconds, &p.Completed, &p.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if mfID.Valid {
		v := int(mfID.Int64)
		p.MediaFileID = &v
	}
	if audID.Valid {
		v := int(audID.Int64)
		p.AudioTrackID = &v
	}
	if subID.Valid {
		v := int(subID.Int64)
		p.SubtitleTrackID = &v
	}
	return &p, nil
}

func (d *DB) ListEpisodeWatchProgressBySeason(ctx context.Context, profileID, seasonID int) (map[int]EpisodeWatchProgress, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT ewp.profile_id, ewp.episode_id, ewp.media_file_id, ewp.audio_track_id, ewp.subtitle_track_id,
		       ewp.position_seconds, ewp.duration_seconds, ewp.completed, ewp.updated_at
		FROM episode_watch_progress ewp
		JOIN episodes e ON e.id = ewp.episode_id
		WHERE ewp.profile_id = ? AND e.season_id = ?
	`, profileID, seasonID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[int]EpisodeWatchProgress)
	for rows.Next() {
		var (
			p     EpisodeWatchProgress
			mfID  sql.NullInt64
			audID sql.NullInt64
			subID sql.NullInt64
		)
		if err := rows.Scan(
			&p.ProfileID, &p.EpisodeID, &mfID, &audID, &subID,
			&p.PositionSeconds, &p.DurationSeconds, &p.Completed, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if mfID.Valid {
			v := int(mfID.Int64)
			p.MediaFileID = &v
		}
		if audID.Valid {
			v := int(audID.Int64)
			p.AudioTrackID = &v
		}
		if subID.Valid {
			v := int(subID.Int64)
			p.SubtitleTrackID = &v
		}
		out[p.EpisodeID] = p
	}
	return out, rows.Err()
}

func (d *DB) ListContinueWatchingShowIDs(ctx context.Context, profileID, limit int) ([]int, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT e.show_id, MAX(ewp.updated_at) AS last_watched
		FROM episode_watch_progress ewp
		JOIN episodes e ON e.id = ewp.episode_id
		WHERE ewp.profile_id = ?
		GROUP BY e.show_id
		ORDER BY last_watched DESC
		LIMIT ?
	`, profileID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var ids []int
	for rows.Next() {
		var showID int
		var lastWatched string
		if err := rows.Scan(&showID, &lastWatched); err != nil {
			return nil, err
		}
		ids = append(ids, showID)
	}
	return ids, rows.Err()
}
// is completed, the next available episode (with a linked media file) in season/episode order.
func (d *DB) GetShowNextUpEpisode(ctx context.Context, profileID, showID int) (*ShowNextUp, error) {
	var (
		ep          Episode
		dataStr     sql.NullString
		mediaFileID sql.NullInt64
		posSec      int
		durSec      int
		completed   bool
		updatedAt   time.Time
	)
	err := d.conn.QueryRowContext(ctx, `
		SELECT e.id, e.show_id, e.season_id, e.season_number, e.episode_number,
		       COALESCE(e.name, ''), COALESCE(e.overview, ''), COALESCE(e.still_path, ''),
		       COALESCE(e.air_date, ''), e.runtime, e.data, e.created_at, e.updated_at,
		       ewp.media_file_id, ewp.position_seconds, ewp.duration_seconds, ewp.completed, ewp.updated_at
		FROM episode_watch_progress ewp
		JOIN episodes e ON e.id = ewp.episode_id
		WHERE ewp.profile_id = ? AND e.show_id = ?
		ORDER BY ewp.updated_at DESC, e.season_number DESC, e.episode_number DESC
		LIMIT 1
	`, profileID, showID).Scan(
		&ep.ID, &ep.ShowID, &ep.SeasonID, &ep.SeasonNumber, &ep.EpisodeNumber,
		&ep.Name, &ep.Overview, &ep.StillPath, &ep.AirDate, &ep.Runtime, &dataStr, &ep.CreatedAt, &ep.UpdatedAt,
		&mediaFileID, &posSec, &durSec, &completed, &updatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if dataStr.Valid {
		ep.Data = json.RawMessage(dataStr.String)
	}

	if !completed {
		var mfPtr *int
		if mediaFileID.Valid {
			v := int(mediaFileID.Int64)
			mfPtr = &v
		}
		return &ShowNextUp{
			Episode:         ep,
			MediaFileID:     mfPtr,
			PositionSeconds: posSec,
			DurationSeconds: durSec,
			UpdatedAt:       &updatedAt,
		}, nil
	}

	// Latest watched episode was completed: find next unwatched episode with a media file
	var nextEp Episode
	var nextDataStr sql.NullString
	var nextMFID int
	err = d.conn.QueryRowContext(ctx, `
		SELECT e.id, e.show_id, e.season_id, e.season_number, e.episode_number,
		       COALESCE(e.name, ''), COALESCE(e.overview, ''), COALESCE(e.still_path, ''),
		       COALESCE(e.air_date, ''), e.runtime, e.data, e.created_at, e.updated_at,
		       (SELECT mf.id FROM media_files mf WHERE mf.episode_id = e.id ORDER BY mf.file_size DESC LIMIT 1) AS mf_id
		FROM episodes e
		LEFT JOIN episode_watch_progress ewp ON ewp.episode_id = e.id AND ewp.profile_id = ?
		WHERE e.show_id = ?
		  AND e.season_number > 0
		  AND (e.season_number > ? OR (e.season_number = ? AND e.episode_number > ?))
		  AND COALESCE(ewp.completed, 0) = 0
		  AND EXISTS (SELECT 1 FROM media_files mf WHERE mf.episode_id = e.id)
		ORDER BY e.season_number ASC, e.episode_number ASC
		LIMIT 1
	`, profileID, showID, ep.SeasonNumber, ep.SeasonNumber, ep.EpisodeNumber).Scan(
		&nextEp.ID, &nextEp.ShowID, &nextEp.SeasonID, &nextEp.SeasonNumber, &nextEp.EpisodeNumber,
		&nextEp.Name, &nextEp.Overview, &nextEp.StillPath, &nextEp.AirDate, &nextEp.Runtime, &nextDataStr, &nextEp.CreatedAt, &nextEp.UpdatedAt,
		&nextMFID,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if nextDataStr.Valid {
		nextEp.Data = json.RawMessage(nextDataStr.String)
	}
	return &ShowNextUp{
		Episode:     nextEp,
		MediaFileID: &nextMFID,
		UpdatedAt:   &updatedAt,
	}, nil
}

// BatchGetShowNextUpEpisodes loads the next-up episode for multiple shows in a single
// window-function query, only running a follow-up query for shows whose latest watched
// episode is completed.
func (d *DB) BatchGetShowNextUpEpisodes(ctx context.Context, profileID int, showIDs []int) (map[int]*ShowNextUp, error) {
	result := make(map[int]*ShowNextUp, len(showIDs))
	if len(showIDs) == 0 {
		return result, nil
	}

	placeholders := make([]string, len(showIDs))
	args := make([]any, 0, len(showIDs)+1)
	args = append(args, profileID)
	for i, id := range showIDs {
		placeholders[i] = "?"
		args = append(args, id)
	}
	query := fmt.Sprintf(`
		WITH ranked AS (
			SELECT e.id, e.show_id, e.season_id, e.season_number, e.episode_number,
			       COALESCE(e.name, '') AS name, COALESCE(e.overview, '') AS overview,
			       COALESCE(e.still_path, '') AS still_path, COALESCE(e.air_date, '') AS air_date,
			       e.runtime, e.data, e.created_at, e.updated_at,
			       ewp.media_file_id, ewp.position_seconds, ewp.duration_seconds,
			       ewp.completed, ewp.updated_at AS ewp_updated_at,
			       ROW_NUMBER() OVER (
			           PARTITION BY e.show_id
			           ORDER BY ewp.updated_at DESC, e.season_number DESC, e.episode_number DESC
			       ) AS rn
			FROM episode_watch_progress ewp
			JOIN episodes e ON e.id = ewp.episode_id
			WHERE ewp.profile_id = ? AND e.show_id IN (%s)
		)
		SELECT id, show_id, season_id, season_number, episode_number,
		       name, overview, still_path, air_date, runtime, data, created_at, updated_at,
		       media_file_id, position_seconds, duration_seconds, completed, ewp_updated_at
		FROM ranked
		WHERE rn = 1
	`, strings.Join(placeholders, ","))

	rows, err := d.conn.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type completedEntry struct {
		ep        Episode
		updatedAt time.Time
	}
	var completedShows []completedEntry
	for rows.Next() {
		var (
			ep          Episode
			dataStr     sql.NullString
			mediaFileID sql.NullInt64
			posSec      int
			durSec      int
			completed   bool
			updatedAt   time.Time
		)
		if err := rows.Scan(
			&ep.ID, &ep.ShowID, &ep.SeasonID, &ep.SeasonNumber, &ep.EpisodeNumber,
			&ep.Name, &ep.Overview, &ep.StillPath, &ep.AirDate, &ep.Runtime, &dataStr, &ep.CreatedAt, &ep.UpdatedAt,
			&mediaFileID, &posSec, &durSec, &completed, &updatedAt,
		); err != nil {
			return nil, err
		}
		if dataStr.Valid {
			ep.Data = json.RawMessage(dataStr.String)
		}
		if !completed {
			var mfPtr *int
			if mediaFileID.Valid {
				v := int(mediaFileID.Int64)
				mfPtr = &v
			}
			ts := updatedAt
			result[ep.ShowID] = &ShowNextUp{
				Episode:         ep,
				MediaFileID:     mfPtr,
				PositionSeconds: posSec,
				DurationSeconds: durSec,
				UpdatedAt:       &ts,
			}
		} else {
			completedShows = append(completedShows, completedEntry{ep: ep, updatedAt: updatedAt})
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for _, c := range completedShows {
		var nextEp Episode
		var nextDataStr sql.NullString
		var nextMFID int
		err := d.conn.QueryRowContext(ctx, `
			SELECT e.id, e.show_id, e.season_id, e.season_number, e.episode_number,
			       COALESCE(e.name, ''), COALESCE(e.overview, ''), COALESCE(e.still_path, ''),
			       COALESCE(e.air_date, ''), e.runtime, e.data, e.created_at, e.updated_at,
			       (SELECT mf.id FROM media_files mf WHERE mf.episode_id = e.id ORDER BY mf.file_size DESC LIMIT 1) AS mf_id
			FROM episodes e
			LEFT JOIN episode_watch_progress ewp ON ewp.episode_id = e.id AND ewp.profile_id = ?
			WHERE e.show_id = ?
			  AND e.season_number > 0
			  AND (e.season_number > ? OR (e.season_number = ? AND e.episode_number > ?))
			  AND COALESCE(ewp.completed, 0) = 0
			  AND EXISTS (SELECT 1 FROM media_files mf WHERE mf.episode_id = e.id)
			ORDER BY e.season_number ASC, e.episode_number ASC
			LIMIT 1
		`, profileID, c.ep.ShowID, c.ep.SeasonNumber, c.ep.SeasonNumber, c.ep.EpisodeNumber).Scan(
			&nextEp.ID, &nextEp.ShowID, &nextEp.SeasonID, &nextEp.SeasonNumber, &nextEp.EpisodeNumber,
			&nextEp.Name, &nextEp.Overview, &nextEp.StillPath, &nextEp.AirDate, &nextEp.Runtime, &nextDataStr, &nextEp.CreatedAt, &nextEp.UpdatedAt,
			&nextMFID,
		)
		if err != nil {
			continue
		}
		if nextDataStr.Valid {
			nextEp.Data = json.RawMessage(nextDataStr.String)
		}
		ts := c.updatedAt
		mf := nextMFID
		result[c.ep.ShowID] = &ShowNextUp{
			Episode:     nextEp,
			MediaFileID: &mf,
			UpdatedAt:   &ts,
		}
	}

	return result, nil
}

func (d *DB) SetShowReaction(ctx context.Context, profileID, showID int, reaction string) error {
	_, err := d.conn.ExecContext(ctx, `
		INSERT INTO profile_show_reactions (profile_id, show_id, reaction, updated_at)
		VALUES (?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(profile_id, show_id) DO UPDATE SET
			reaction = excluded.reaction,
			updated_at = CURRENT_TIMESTAMP
	`, profileID, showID, reaction)
	return err
}

func (d *DB) GetShowReaction(ctx context.Context, profileID, showID int) (string, error) {
	var reaction string
	err := d.conn.QueryRowContext(ctx, `
		SELECT reaction FROM profile_show_reactions WHERE profile_id = ? AND show_id = ?
	`, profileID, showID).Scan(&reaction)
	if err == sql.ErrNoRows {
		return "", nil
	}
	return reaction, err
}

func (d *DB) DeleteShowReaction(ctx context.Context, profileID, showID int) error {
	_, err := d.conn.ExecContext(ctx, `DELETE FROM profile_show_reactions WHERE profile_id = ? AND show_id = ?`, profileID, showID)
	return err
}
