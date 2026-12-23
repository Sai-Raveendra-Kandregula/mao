package db

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// ----------------------------------------------------------------------------
// MediaFile Entity & Operations
// ----------------------------------------------------------------------------

type MediaFile struct {
	ID              int        `json:"id"`
	LibraryID       int        `json:"library_id"`
	FilePath        string     `json:"file_path"`
	FileName        string     `json:"file_name"`
	FileSize        int64      `json:"file_size"`
	Extension       string     `json:"extension"`
	ModTime         time.Time  `json:"mod_time"`
	ParsedTitle     string     `json:"parsed_title"`
	ParsedYear      *int       `json:"parsed_year,omitempty"`
	ParsedSeason    *int       `json:"parsed_season,omitempty"`
	ParsedEpisode   *int       `json:"parsed_episode,omitempty"`
	MovieID         *int       `json:"movie_id,omitempty"`
	EpisodeID       *int       `json:"episode_id,omitempty"`
	MatchStatus     string     `json:"match_status"` // 'matched', 'unmatched', 'ignored'
	MediaInfoJSON   string     `json:"mediainfo_json,omitempty"`
	VideoCodec      string     `json:"video_codec,omitempty"`
	Resolution      string     `json:"resolution,omitempty"`
	ResolutionLabel string     `json:"resolution_label,omitempty"`
	HDRFormat       string     `json:"hdr_format,omitempty"`
	AudioCodec      string     `json:"audio_codec,omitempty"`
	AudioChannels   string     `json:"audio_channels,omitempty"`
	DurationSeconds int        `json:"duration_seconds,omitempty"`
	ChaptersJSON    string     `json:"chapters_json,omitempty"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
}

func (d *DB) UpsertMediaFile(ctx context.Context, mf *MediaFile) error {
	meta := ExtractMediaFilterMeta(mf.MediaInfoJSON, mf.ChaptersJSON, mf.HDRFormat, mf.VideoCodec, mf.AudioCodec, mf.AudioChannels)
	query := `
	INSERT INTO media_files (
		library_id, file_path, file_name, file_size, extension, mod_time,
		parsed_title, parsed_year, parsed_season, parsed_episode, movie_id, episode_id, match_status, mediainfo_json,
		video_codec, resolution, resolution_label, hdr_format, audio_codec,
		audio_channels, duration_seconds, chapters_json,
		has_chapters, has_subs, audio_track_count, audio_formats_json,
		audio_channels_json, audio_languages_json, subtitle_languages_json,
		hdr_tags_json, video_codec_norm, updated_at
	) VALUES (
		?, ?, ?, ?, ?, ?,
		?, ?, ?, ?, ?, ?, ?, ?,
		?, ?, ?, ?, ?,
		?, ?, ?,
		?, ?, ?, ?,
		?, ?, ?,
		?, ?, CURRENT_TIMESTAMP
	)
	ON CONFLICT(file_path) DO UPDATE SET
		library_id = excluded.library_id,
		file_name = excluded.file_name,
		file_size = excluded.file_size,
		extension = excluded.extension,
		mod_time = excluded.mod_time,
		parsed_title = excluded.parsed_title,
		parsed_year = excluded.parsed_year,
		parsed_season = excluded.parsed_season,
		parsed_episode = excluded.parsed_episode,
		movie_id = CASE WHEN media_files.movie_id IS NOT NULL THEN media_files.movie_id ELSE excluded.movie_id END,
		episode_id = CASE WHEN media_files.episode_id IS NOT NULL THEN media_files.episode_id ELSE excluded.episode_id END,
		match_status = CASE WHEN media_files.movie_id IS NOT NULL OR media_files.episode_id IS NOT NULL THEN 'matched' ELSE excluded.match_status END,
		mediainfo_json = excluded.mediainfo_json,
		video_codec = excluded.video_codec,
		resolution = excluded.resolution,
		resolution_label = excluded.resolution_label,
		hdr_format = excluded.hdr_format,
		audio_codec = excluded.audio_codec,
		audio_channels = excluded.audio_channels,
		duration_seconds = excluded.duration_seconds,
		chapters_json = excluded.chapters_json,
		has_chapters = excluded.has_chapters,
		has_subs = excluded.has_subs,
		audio_track_count = excluded.audio_track_count,
		audio_formats_json = excluded.audio_formats_json,
		audio_channels_json = excluded.audio_channels_json,
		audio_languages_json = excluded.audio_languages_json,
		subtitle_languages_json = excluded.subtitle_languages_json,
		hdr_tags_json = excluded.hdr_tags_json,
		video_codec_norm = excluded.video_codec_norm,
		updated_at = CURRENT_TIMESTAMP
	RETURNING id;
	`

	var id int
	err := d.conn.QueryRowContext(ctx, query,
		mf.LibraryID, mf.FilePath, mf.FileName, mf.FileSize, mf.Extension, mf.ModTime,
		mf.ParsedTitle, mf.ParsedYear, mf.ParsedSeason, mf.ParsedEpisode, mf.MovieID, mf.EpisodeID, mf.MatchStatus, mf.MediaInfoJSON,
		mf.VideoCodec, mf.Resolution, mf.ResolutionLabel, mf.HDRFormat, mf.AudioCodec,
		mf.AudioChannels, mf.DurationSeconds, mf.ChaptersJSON,
		meta.HasChapters, meta.HasSubs, meta.AudioTrackCount, meta.AudioFormatsJSON,
		meta.AudioChannelsJSON, meta.AudioLanguagesJSON, meta.SubtitleLanguagesJSON,
		meta.HDRTagsJSON, meta.VideoCodecNorm,
	).Scan(&id)
	if err != nil {
		return fmt.Errorf("failed to upsert media file: %w", err)
	}
	mf.ID = id
	return nil
}

func (d *DB) GetMediaFileByPath(ctx context.Context, path string) (*MediaFile, error) {
	row := d.conn.QueryRowContext(ctx,
		`SELECT id, library_id, file_path, file_name, file_size, extension, mod_time,
		        parsed_title, parsed_year, parsed_season, parsed_episode, movie_id, episode_id, match_status, mediainfo_json,
		        video_codec, resolution, resolution_label, hdr_format, audio_codec,
		        audio_channels, duration_seconds, chapters_json, created_at, updated_at
		 FROM media_files WHERE file_path = ?`,
		path,
	)
	return scanMediaFile(row)
}

func (d *DB) GetMediaFileByID(ctx context.Context, id int) (*MediaFile, error) {
	row := d.conn.QueryRowContext(ctx,
		`SELECT id, library_id, file_path, file_name, file_size, extension, mod_time,
		        parsed_title, parsed_year, parsed_season, parsed_episode, movie_id, episode_id, match_status, mediainfo_json,
		        video_codec, resolution, resolution_label, hdr_format, audio_codec,
		        audio_channels, duration_seconds, chapters_json, created_at, updated_at
		 FROM media_files WHERE id = ?`,
		id,
	)
	return scanMediaFile(row)
}

func (d *DB) GetMediaFilesForMovie(ctx context.Context, movieID int) ([]MediaFile, error) {
	rows, err := d.conn.QueryContext(ctx,
		`SELECT id, library_id, file_path, file_name, file_size, extension, mod_time,
		        parsed_title, parsed_year, parsed_season, parsed_episode, movie_id, episode_id, match_status, mediainfo_json,
		        video_codec, resolution, resolution_label, hdr_format, audio_codec,
		        audio_channels, duration_seconds, chapters_json, created_at, updated_at
		 FROM media_files WHERE movie_id = ? ORDER BY file_size DESC`,
		movieID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanMediaFiles(rows)
}

func (d *DB) GetMediaFilesByEpisode(ctx context.Context, episodeID int) ([]MediaFile, error) {
	rows, err := d.conn.QueryContext(ctx,
		`SELECT id, library_id, file_path, file_name, file_size, extension, mod_time,
		        parsed_title, parsed_year, parsed_season, parsed_episode, movie_id, episode_id, match_status, mediainfo_json,
		        video_codec, resolution, resolution_label, hdr_format, audio_codec,
		        audio_channels, duration_seconds, chapters_json, created_at, updated_at
		 FROM media_files WHERE episode_id = ? ORDER BY file_size DESC`,
		episodeID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	return scanMediaFiles(rows)
}

func (d *DB) LinkMediaFileToEpisode(ctx context.Context, id int, episodeID int) error {
	_, err := d.conn.ExecContext(ctx,
		`UPDATE media_files SET episode_id = ?, movie_id = NULL, match_status = 'matched', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		episodeID, id,
	)
	return err
}

func (d *DB) GetUnmatchedMediaFiles(ctx context.Context, limit, offset int) ([]MediaFile, int, error) {
	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	var total int
	err := d.conn.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM media_files WHERE match_status = 'unmatched'`,
	).Scan(&total)
	if err != nil {
		return nil, 0, err
	}

	rows, err := d.conn.QueryContext(ctx,
		`SELECT id, library_id, file_path, file_name, file_size, extension, mod_time,
		        parsed_title, parsed_year, parsed_season, parsed_episode, movie_id, episode_id, match_status, mediainfo_json,
		        video_codec, resolution, resolution_label, hdr_format, audio_codec,
		        audio_channels, duration_seconds, chapters_json, created_at, updated_at
		 FROM media_files WHERE match_status = 'unmatched'
		 ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
		limit, offset,
	)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	files, err := scanMediaFiles(rows)
	return files, total, err
}

func (d *DB) UpdateMediaFileMatch(ctx context.Context, id int, movieID *int, matchStatus string) error {
	_, err := d.conn.ExecContext(ctx,
		`UPDATE media_files SET movie_id = ?, match_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		movieID, matchStatus, id,
	)
	return err
}

func (d *DB) UpdateMediaFileChapters(ctx context.Context, id int, chaptersJSON string) error {
	_, err := d.conn.ExecContext(ctx,
		`UPDATE media_files SET chapters_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		chaptersJSON, id,
	)
	return err
}

func (d *DB) DeleteMediaFileByPath(ctx context.Context, filePath string) error {
	_, err := d.conn.ExecContext(ctx, `DELETE FROM media_files WHERE file_path = ?`, filePath)
	return err
}

func (d *DB) GetMediaFilePathsByLibrary(ctx context.Context, libraryID int) ([]string, error) {
	rows, err := d.conn.QueryContext(ctx, `SELECT file_path FROM media_files WHERE library_id = ?`, libraryID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var paths []string
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		paths = append(paths, p)
	}
	return paths, rows.Err()
}

// ----------------------------------------------------------------------------
// Internal Scan Helpers
// ----------------------------------------------------------------------------

type scannable interface {
	Scan(dest ...interface{}) error
}

func scanMediaFile(s scannable) (*MediaFile, error) {
	var mf MediaFile
	var (
		parsedTitle     sql.NullString
		parsedYear      sql.NullInt64
		parsedSeason    sql.NullInt64
		parsedEpisode   sql.NullInt64
		movieID         sql.NullInt64
		episodeID       sql.NullInt64
		mediainfoJSON   sql.NullString
		videoCodec      sql.NullString
		resolution      sql.NullString
		resolutionLabel sql.NullString
		hdrFormat       sql.NullString
		audioCodec      sql.NullString
		audioChannels   sql.NullString
		durationSeconds sql.NullInt64
		chaptersJSON    sql.NullString
	)

	err := s.Scan(
		&mf.ID, &mf.LibraryID, &mf.FilePath, &mf.FileName, &mf.FileSize, &mf.Extension, &mf.ModTime,
		&parsedTitle, &parsedYear, &parsedSeason, &parsedEpisode, &movieID, &episodeID, &mf.MatchStatus, &mediainfoJSON,
		&videoCodec, &resolution, &resolutionLabel, &hdrFormat, &audioCodec,
		&audioChannels, &durationSeconds, &chaptersJSON, &mf.CreatedAt, &mf.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	if parsedTitle.Valid {
		mf.ParsedTitle = parsedTitle.String
	}
	if parsedYear.Valid {
		y := int(parsedYear.Int64)
		mf.ParsedYear = &y
	}
	if parsedSeason.Valid {
		s := int(parsedSeason.Int64)
		mf.ParsedSeason = &s
	}
	if parsedEpisode.Valid {
		e := int(parsedEpisode.Int64)
		mf.ParsedEpisode = &e
	}
	if movieID.Valid {
		m := int(movieID.Int64)
		mf.MovieID = &m
	}
	if episodeID.Valid {
		ep := int(episodeID.Int64)
		mf.EpisodeID = &ep
	}
	if mediainfoJSON.Valid {
		mf.MediaInfoJSON = mediainfoJSON.String
	}
	if chaptersJSON.Valid {
		mf.ChaptersJSON = chaptersJSON.String
	}
	if videoCodec.Valid {
		mf.VideoCodec = videoCodec.String
	}
	if resolution.Valid {
		mf.Resolution = resolution.String
	}
	if resolutionLabel.Valid {
		mf.ResolutionLabel = resolutionLabel.String
	}
	if hdrFormat.Valid {
		mf.HDRFormat = hdrFormat.String
	}
	if audioCodec.Valid {
		mf.AudioCodec = audioCodec.String
	}
	if audioChannels.Valid {
		mf.AudioChannels = audioChannels.String
	}
	if durationSeconds.Valid {
		mf.DurationSeconds = int(durationSeconds.Int64)
	}

	return &mf, nil
}

func scanMediaFiles(rows *sql.Rows) ([]MediaFile, error) {
	var results []MediaFile
	for rows.Next() {
		mf, err := scanMediaFile(rows)
		if err != nil {
			return nil, err
		}
		if mf != nil {
			results = append(results, *mf)
		}
	}
	return results, rows.Err()
}
