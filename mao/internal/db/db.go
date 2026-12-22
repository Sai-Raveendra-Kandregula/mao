package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

type DB struct {
	conn *sql.DB
}

func Open(dbPath string) (*DB, error) {
	dir := filepath.Dir(dbPath)
	if dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0755); err != nil {
			return nil, fmt.Errorf("failed to create db directory: %w", err)
		}
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("failed to open sqlite db: %w", err)
	}

	// Enable WAL mode and foreign keys for performance and integrity
	if _, err := db.Exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;"); err != nil {
		return nil, fmt.Errorf("failed to configure sqlite pragma: %w", err)
	}

	if err := migrate(db); err != nil {
		return nil, fmt.Errorf("failed to migrate schema: %w", err)
	}

	d := &DB{conn: db}
	if err := d.backfillMediaFilterMeta(context.Background()); err != nil {
		return nil, fmt.Errorf("failed to backfill media filter metadata: %w", err)
	}

	return d, nil
}

func (d *DB) Close() error {
	return d.conn.Close()
}

func migrate(db *sql.DB) error {
	schema := `
	CREATE TABLE IF NOT EXISTS movies (
		id INTEGER PRIMARY KEY,
		data JSON NOT NULL,
		title TEXT GENERATED ALWAYS AS (data->>'title') STORED,
		overview TEXT GENERATED ALWAYS AS (data->>'overview') STORED,
		cast_json TEXT GENERATED ALWAYS AS (data->'credits'->>'cast') STORED,
		crew_json TEXT GENERATED ALWAYS AS (data->'credits'->>'crew') STORED,
		release_date TEXT GENERATED ALWAYS AS (data->>'release_date') STORED,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_movies_title ON movies(title);
	CREATE INDEX IF NOT EXISTS idx_movies_release_date ON movies(release_date);
	CREATE INDEX IF NOT EXISTS idx_movies_updated_at ON movies(updated_at);

	CREATE TABLE IF NOT EXISTS collections (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		overview TEXT,
		poster_url TEXT,
		backdrop_url TEXT,
		tmdb_id INTEGER UNIQUE,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_collections_tmdb_id ON collections(tmdb_id);

	CREATE TABLE IF NOT EXISTS movie_collections (
		movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
		collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
		sort_order INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (movie_id, collection_id)
	);
	CREATE INDEX IF NOT EXISTS idx_movie_collections_collection_id ON movie_collections(collection_id);

	CREATE TABLE IF NOT EXISTS libraries (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		path TEXT NOT NULL UNIQUE,
		enabled BOOLEAN NOT NULL DEFAULT 1,
		last_scanned_at DATETIME,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_libraries_path ON libraries(path);

	CREATE TABLE IF NOT EXISTS media_files (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
		file_path TEXT NOT NULL UNIQUE,
		file_name TEXT NOT NULL,
		file_size INTEGER NOT NULL,
		extension TEXT NOT NULL,
		mod_time DATETIME NOT NULL,
		parsed_title TEXT,
		parsed_year INTEGER,
		movie_id INTEGER NULL REFERENCES movies(id) ON DELETE SET NULL,
		match_status TEXT NOT NULL DEFAULT 'unmatched',
		mediainfo_json JSON,
		video_codec TEXT,
		resolution TEXT,
		resolution_label TEXT,
		hdr_format TEXT,
		audio_codec TEXT,
		audio_channels TEXT,
		duration_seconds INTEGER,
		chapters_json TEXT,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_media_files_library_id ON media_files(library_id);
	CREATE INDEX IF NOT EXISTS idx_media_files_movie_id ON media_files(movie_id);
	CREATE INDEX IF NOT EXISTS idx_media_files_match_status ON media_files(match_status);
	CREATE INDEX IF NOT EXISTS idx_media_files_file_path ON media_files(file_path);

	-- Server configuration table
	CREATE TABLE IF NOT EXISTS server_config (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	INSERT OR IGNORE INTO server_config (key, value) VALUES ('completion_threshold_percent', '90');
	INSERT OR IGNORE INTO server_config (key, value) VALUES ('watch_again_cooldown_days', '7');

	-- User accounts table
	CREATE TABLE IF NOT EXISTS users (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		username TEXT NOT NULL UNIQUE COLLATE NOCASE,
		password_hash TEXT NOT NULL,
		is_admin BOOLEAN NOT NULL DEFAULT 0,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);

	-- Viewer profiles table
	CREATE TABLE IF NOT EXISTS profiles (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		avatar_color TEXT NOT NULL DEFAULT '#3b82f6',
		avatar_icon TEXT NOT NULL DEFAULT 'user',
		avatar_image_path TEXT,
		is_admin BOOLEAN NOT NULL DEFAULT 0,
		pin_hash TEXT,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_profiles_created ON profiles(created_at);

	-- Device & user sessions table
	CREATE TABLE IF NOT EXISTS sessions (
		id TEXT PRIMARY KEY,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
		device_name TEXT,
		device_type TEXT,
		ip_address TEXT,
		expires_at DATETIME NOT NULL,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
	CREATE INDEX IF NOT EXISTS idx_sessions_profile ON sessions(profile_id);
	CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

	-- Profile-scoped watch progress table
	CREATE TABLE IF NOT EXISTS watch_progress (
		profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
		movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
		media_file_id INTEGER REFERENCES media_files(id) ON DELETE SET NULL,
		audio_track_id INTEGER NULL,
		subtitle_track_id INTEGER NULL,
		position_seconds INTEGER NOT NULL DEFAULT 0,
		duration_seconds INTEGER NOT NULL DEFAULT 0,
		completed BOOLEAN NOT NULL DEFAULT 0,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY (profile_id, movie_id)
	);
	CREATE INDEX IF NOT EXISTS idx_watch_progress_profile ON watch_progress(profile_id, updated_at DESC);

	-- Profile-scoped watch history sessions table
	CREATE TABLE IF NOT EXISTS watch_history (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
		movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
		media_file_id INTEGER REFERENCES media_files(id) ON DELETE SET NULL,
		started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		last_watched_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		position_seconds INTEGER NOT NULL DEFAULT 0,
		duration_seconds INTEGER NOT NULL DEFAULT 0,
		completed BOOLEAN NOT NULL DEFAULT 0
	);
	CREATE INDEX IF NOT EXISTS idx_watch_history_profile_recent ON watch_history(profile_id, last_watched_at DESC);
	CREATE INDEX IF NOT EXISTS idx_watch_history_profile_movie ON watch_history(profile_id, movie_id, last_watched_at DESC);

	INSERT INTO watch_history (profile_id, movie_id, media_file_id, started_at, last_watched_at, position_seconds, duration_seconds, completed)
	SELECT profile_id, movie_id, media_file_id, updated_at, updated_at, position_seconds, duration_seconds, completed
	FROM watch_progress
	WHERE NOT EXISTS (SELECT 1 FROM watch_history);

	CREATE TABLE IF NOT EXISTS activity_logs (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		event_type TEXT NOT NULL,
		user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		username TEXT,
		profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
		profile_name TEXT,
		movie_id INTEGER REFERENCES movies(id) ON DELETE SET NULL,
		movie_title TEXT,
		media_file_id INTEGER REFERENCES media_files(id) ON DELETE SET NULL,
		user_agent TEXT,
		ip_address TEXT,
		details TEXT,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at DESC);
	CREATE INDEX IF NOT EXISTS idx_activity_logs_event_type ON activity_logs(event_type, created_at DESC);

	CREATE TABLE IF NOT EXISTS movie_people (
		movie_id INTEGER NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
		person_id INTEGER NOT NULL,
		role_type TEXT NOT NULL,
		PRIMARY KEY (movie_id, person_id, role_type)
	);
	CREATE INDEX IF NOT EXISTS idx_movie_people_person_id ON movie_people(person_id);

	INSERT OR IGNORE INTO movie_people (movie_id, person_id, role_type)
	SELECT m.id, CAST(j.value->>'id' AS INTEGER), 'cast'
	FROM movies m, json_each(COALESCE(m.cast_json, '[]')) j
	WHERE NOT EXISTS (SELECT 1 FROM movie_people WHERE role_type = 'cast')
	  AND j.value->>'id' IS NOT NULL;

	INSERT OR IGNORE INTO movie_people (movie_id, person_id, role_type)
	SELECT m.id, CAST(j.value->>'id' AS INTEGER), 'crew'
	FROM movies m, json_each(COALESCE(m.crew_json, '[]')) j
	WHERE NOT EXISTS (SELECT 1 FROM movie_people WHERE role_type = 'crew')
	  AND j.value->>'id' IS NOT NULL;

	CREATE TABLE IF NOT EXISTS people (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		biography TEXT,
		birthday TEXT,
		deathday TEXT,
		place_of_birth TEXT,
		known_for_department TEXT,
		profile_path TEXT,
		profile_url TEXT,
		popularity REAL DEFAULT 0,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS profile_movie_reactions (
		profile_id INTEGER NOT NULL,
		movie_id INTEGER NOT NULL,
		reaction TEXT NOT NULL CHECK (reaction IN ('dislike', 'like', 'love')),
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY (profile_id, movie_id),
		FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
		FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE
	);
	CREATE INDEX IF NOT EXISTS idx_profile_movie_reactions_profile ON profile_movie_reactions(profile_id);

	CREATE TABLE IF NOT EXISTS profile_watchlist (
		profile_id INTEGER NOT NULL,
		item_type TEXT NOT NULL DEFAULT 'title' CHECK (item_type IN ('title', 'show')),
		item_id INTEGER NOT NULL,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY (profile_id, item_type, item_id),
		FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
	);
	CREATE INDEX IF NOT EXISTS idx_profile_watchlist_profile_created ON profile_watchlist(profile_id, item_type, created_at DESC);
	`
	_, err := db.Exec(schema)
	if err != nil {
		return err
	}
	_, _ = db.Exec("ALTER TABLE watch_progress ADD COLUMN audio_track_id INTEGER NULL;")
	_, _ = db.Exec("ALTER TABLE watch_progress ADD COLUMN subtitle_track_id INTEGER NULL;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN chapters_json TEXT;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN has_chapters BOOLEAN NOT NULL DEFAULT 0;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN has_subs BOOLEAN NOT NULL DEFAULT 0;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN audio_track_count INTEGER NOT NULL DEFAULT 0;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN audio_formats_json TEXT;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN audio_channels_json TEXT;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN audio_languages_json TEXT;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN subtitle_languages_json TEXT;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN hdr_tags_json TEXT;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN video_codec_norm TEXT;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN credits_start_seconds REAL NULL;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN credits_end_seconds REAL NULL;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN credits_source TEXT NULL;")
	_, _ = db.Exec("ALTER TABLE media_files ADD COLUMN version_label TEXT NULL;")
	_, _ = db.Exec("ALTER TABLE profiles ADD COLUMN subtitle_prefs_json TEXT;")
	_, _ = db.Exec("ALTER TABLE watch_history ADD COLUMN watched_seconds INTEGER NOT NULL DEFAULT 0;")
	_, _ = db.Exec(`
		UPDATE watch_history
		SET watched_seconds = CASE
			WHEN julianday(last_watched_at) > julianday(started_at) THEN
				MIN(CASE WHEN duration_seconds > 0 THEN duration_seconds ELSE position_seconds END,
					MAX(0, CAST((julianday(last_watched_at) - julianday(started_at)) * 86400 AS INTEGER)))
			ELSE MAX(0, position_seconds)
		END
		WHERE watched_seconds = 0
		  AND NOT EXISTS (SELECT 1 FROM watch_history WHERE watched_seconds > 0);
	`)
	return nil
}

func (d *DB) SaveMovie(ctx context.Context, id int, rawData map[string]interface{}) error {
	jsonBytes, err := json.Marshal(rawData)
	if err != nil {
		return fmt.Errorf("failed to marshal movie data: %w", err)
	}

	query := `
	INSERT INTO movies (id, data, updated_at) 
	VALUES (?, ?, CURRENT_TIMESTAMP)
	ON CONFLICT(id) DO UPDATE SET 
		data = excluded.data, 
		updated_at = CURRENT_TIMESTAMP;
	`
	_, err = d.conn.ExecContext(ctx, query, id, string(jsonBytes))
	if err != nil {
		return err
	}
	return d.syncMoviePeople(ctx, id, jsonBytes)
}

func (d *DB) GetMovieRaw(ctx context.Context, id int) ([]byte, error) {
	var dataStr string
	err := d.conn.QueryRowContext(ctx, "SELECT data FROM movies WHERE id = ?", id).Scan(&dataStr)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return []byte(dataStr), nil
}

func (d *DB) ListFeaturedMoviesRaw(ctx context.Context, limit int) ([][]byte, error) {
	if limit <= 0 {
		limit = 15
	}
	rows, err := d.conn.QueryContext(ctx, `
		SELECT data
		FROM movies
		WHERE EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id)
		ORDER BY
			CASE WHEN COALESCE(data->'images'->>'backdrop_url', '') != '' THEN 0 ELSE 1 END ASC,
			CASE WHEN COALESCE(data->'images'->>'logo_url', '') != '' THEN 0 ELSE 1 END ASC,
			CAST(COALESCE(data->>'vote_average', 0) AS REAL) DESC,
			created_at DESC,
			id DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results [][]byte
	for rows.Next() {
		var raw string
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		results = append(results, []byte(raw))
	}
	return results, rows.Err()
}

type MovieSummaryRow struct {
	ID          int
	Title       string
	Overview    string
	ReleaseDate string
	VoteAverage float64
	ImagesJSON  string
}

func (d *DB) ListMovies(ctx context.Context, query string, genres []string, sort string, limit, offset int) ([]MovieSummaryRow, error) {
	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	var conditions []string
	var args []interface{}

	if query != "" {
		conditions = append(conditions, "title LIKE ?")
		args = append(args, "%"+query+"%")
	}

	if len(genres) > 0 {
		placeholders := make([]string, len(genres))
		for i, g := range genres {
			placeholders[i] = "?"
			args = append(args, g)
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM json_each(movies.data, '$.genres') WHERE value->>'name' COLLATE NOCASE IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	whereClause := ""
	if len(conditions) > 0 {
		whereClause = "WHERE " + strings.Join(conditions, " AND ")
	}

	orderClause := "ORDER BY created_at DESC, id DESC"
	switch sort {
	case "recently_released":
		orderClause = "ORDER BY release_date DESC, id DESC"
	case "rating":
		orderClause = "ORDER BY CAST(COALESCE(data->>'vote_average', 0) AS REAL) DESC, id DESC"
	case "title_asc":
		orderClause = "ORDER BY title COLLATE NOCASE ASC, id ASC"
	case "title_desc":
		orderClause = "ORDER BY title COLLATE NOCASE DESC, id DESC"
	case "recently_added":
		orderClause = "ORDER BY created_at DESC, id DESC"
	}

	sqlQuery := fmt.Sprintf(`
		SELECT id, title, overview, release_date, COALESCE(data->>'vote_average', 0), data->'images'
		FROM movies
		%s
		%s
		LIMIT ? OFFSET ?
	`, whereClause, orderClause)

	args = append(args, limit, offset)

	rows, err := d.conn.QueryContext(ctx, sqlQuery, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []MovieSummaryRow
	for rows.Next() {
		var row MovieSummaryRow
		var imagesRaw sql.NullString
		if err := rows.Scan(&row.ID, &row.Title, &row.Overview, &row.ReleaseDate, &row.VoteAverage, &imagesRaw); err != nil {
			return nil, err
		}
		if imagesRaw.Valid {
			row.ImagesJSON = imagesRaw.String
		}
		results = append(results, row)
	}
	return results, rows.Err()
}

// ListGenres returns distinct genre names present across cached movies.
func (d *DB) ListGenres(ctx context.Context) ([]string, error) {
	sqlQuery := `
		SELECT DISTINCT value->>'name' AS genre
		FROM movies, json_each(movies.data, '$.genres')
		WHERE value->>'name' IS NOT NULL AND value->>'name' != ''
		ORDER BY genre ASC
	`
	rows, err := d.conn.QueryContext(ctx, sqlQuery)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var genres []string
	for rows.Next() {
		var g string
		if err := rows.Scan(&g); err != nil {
			return nil, err
		}
		genres = append(genres, g)
	}
	return genres, rows.Err()
}

// ----------------------------------------------------------------------------
// Library Entity & Operations
// ----------------------------------------------------------------------------

type Library struct {
	ID            int        `json:"id"`
	Name          string     `json:"name"`
	Path          string     `json:"path"`
	Enabled       bool       `json:"enabled"`
	LastScannedAt *time.Time `json:"last_scanned_at,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

func (d *DB) CreateLibrary(ctx context.Context, name, path string) (*Library, error) {
	cleanPath := filepath.Clean(path)
	res, err := d.conn.ExecContext(ctx,
		`INSERT INTO libraries (name, path, enabled) VALUES (?, ?, 1)`,
		name, cleanPath,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to create library: %w", err)
	}

	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}

	return d.GetLibrary(ctx, int(id))
}

func (d *DB) ListLibraries(ctx context.Context) ([]Library, error) {
	rows, err := d.conn.QueryContext(ctx,
		`SELECT id, name, path, enabled, last_scanned_at, created_at, updated_at FROM libraries ORDER BY id ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var libs []Library
	for rows.Next() {
		var l Library
		var lastScanned sql.NullTime
		if err := rows.Scan(&l.ID, &l.Name, &l.Path, &l.Enabled, &lastScanned, &l.CreatedAt, &l.UpdatedAt); err != nil {
			return nil, err
		}
		if lastScanned.Valid {
			l.LastScannedAt = &lastScanned.Time
		}
		libs = append(libs, l)
	}
	return libs, rows.Err()
}

func (d *DB) GetLibrary(ctx context.Context, id int) (*Library, error) {
	var l Library
	var lastScanned sql.NullTime
	err := d.conn.QueryRowContext(ctx,
		`SELECT id, name, path, enabled, last_scanned_at, created_at, updated_at FROM libraries WHERE id = ?`,
		id,
	).Scan(&l.ID, &l.Name, &l.Path, &l.Enabled, &lastScanned, &l.CreatedAt, &l.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if lastScanned.Valid {
		l.LastScannedAt = &lastScanned.Time
	}
	return &l, nil
}

func (d *DB) DeleteLibrary(ctx context.Context, id int) error {
	_, err := d.conn.ExecContext(ctx, `DELETE FROM libraries WHERE id = ?`, id)
	return err
}

func (d *DB) UpdateLibraryLastScanned(ctx context.Context, id int) error {
	_, err := d.conn.ExecContext(ctx,
		`UPDATE libraries SET last_scanned_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		id,
	)
	return err
}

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
	MovieID         *int       `json:"movie_id,omitempty"`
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
		parsed_title, parsed_year, movie_id, match_status, mediainfo_json,
		video_codec, resolution, resolution_label, hdr_format, audio_codec,
		audio_channels, duration_seconds, chapters_json,
		has_chapters, has_subs, audio_track_count, audio_formats_json,
		audio_channels_json, audio_languages_json, subtitle_languages_json,
		hdr_tags_json, video_codec_norm, updated_at
	) VALUES (
		?, ?, ?, ?, ?, ?,
		?, ?, ?, ?, ?,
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
		movie_id = CASE WHEN media_files.movie_id IS NOT NULL THEN media_files.movie_id ELSE excluded.movie_id END,
		match_status = CASE WHEN media_files.movie_id IS NOT NULL THEN 'matched' ELSE excluded.match_status END,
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
		mf.ParsedTitle, mf.ParsedYear, mf.MovieID, mf.MatchStatus, mf.MediaInfoJSON,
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
		        parsed_title, parsed_year, movie_id, match_status, mediainfo_json,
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
		        parsed_title, parsed_year, movie_id, match_status, mediainfo_json,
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
		        parsed_title, parsed_year, movie_id, match_status, mediainfo_json,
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
		        parsed_title, parsed_year, movie_id, match_status, mediainfo_json,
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

// ----------------------------------------------------------------------------
// Collections
// ----------------------------------------------------------------------------

type Collection struct {
	ID          int       `json:"id"`
	Name        string    `json:"name"`
	Overview    string    `json:"overview,omitempty"`
	PosterURL   string    `json:"poster_url,omitempty"`
	BackdropURL string    `json:"backdrop_url,omitempty"`
	TMDBID      *int      `json:"tmdb_id,omitempty"`
	MovieCount  int       `json:"movie_count"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

func (d *DB) UpsertTMDBCollection(ctx context.Context, tmdbID int, name, overview, posterURL, backdropURL string) (int, error) {
	query := `
	INSERT INTO collections (tmdb_id, name, overview, poster_url, backdrop_url, updated_at)
	VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
	ON CONFLICT(tmdb_id) DO UPDATE SET
		name = excluded.name,
		overview = COALESCE(NULLIF(excluded.overview, ''), collections.overview),
		poster_url = COALESCE(NULLIF(excluded.poster_url, ''), collections.poster_url),
		backdrop_url = COALESCE(NULLIF(excluded.backdrop_url, ''), collections.backdrop_url),
		updated_at = CURRENT_TIMESTAMP
	RETURNING id;
	`
	var id int
	err := d.conn.QueryRowContext(ctx, query, tmdbID, name, overview, posterURL, backdropURL).Scan(&id)
	return id, err
}

func (d *DB) AddMovieToCollection(ctx context.Context, movieID, collectionID, sortOrder int) error {
	_, err := d.conn.ExecContext(ctx, `
		INSERT INTO movie_collections (movie_id, collection_id, sort_order)
		VALUES (?, ?, ?)
		ON CONFLICT(movie_id, collection_id) DO UPDATE SET sort_order = excluded.sort_order
	`, movieID, collectionID, sortOrder)
	return err
}

func (d *DB) GetCollectionsForMovie(ctx context.Context, movieID int) ([]Collection, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT c.id, c.name, COALESCE(c.overview, ''), COALESCE(c.poster_url, ''), COALESCE(c.backdrop_url, ''),
		       c.tmdb_id, (SELECT COUNT(*) FROM movie_collections mc2 WHERE mc2.collection_id = c.id) AS movie_count,
		       c.created_at, c.updated_at
		FROM collections c
		INNER JOIN movie_collections mc ON mc.collection_id = c.id
		WHERE mc.movie_id = ?
		ORDER BY c.name ASC
	`, movieID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var cols []Collection
	for rows.Next() {
		var c Collection
		var tmdbID sql.NullInt64
		if err := rows.Scan(&c.ID, &c.Name, &c.Overview, &c.PosterURL, &c.BackdropURL, &tmdbID, &c.MovieCount, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, err
		}
		if tmdbID.Valid {
			v := int(tmdbID.Int64)
			c.TMDBID = &v
		}
		cols = append(cols, c)
	}
	return cols, rows.Err()
}

func (d *DB) ListCollections(ctx context.Context, includeSingleItem bool) ([]Collection, error) {
	havingClause := "HAVING movie_count > 1"
	if includeSingleItem {
		havingClause = "HAVING movie_count > 0"
	}
	rows, err := d.conn.QueryContext(ctx, fmt.Sprintf(`
		SELECT c.id, c.name, COALESCE(c.overview, ''), COALESCE(c.poster_url, ''), COALESCE(c.backdrop_url, ''),
		       c.tmdb_id, COUNT(mc.movie_id) AS movie_count, c.created_at, c.updated_at
		FROM collections c
		INNER JOIN movie_collections mc ON mc.collection_id = c.id
		GROUP BY c.id
		%s
		ORDER BY c.name ASC
	`, havingClause))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var cols []Collection
	for rows.Next() {
		var c Collection
		var tmdbID sql.NullInt64
		if err := rows.Scan(&c.ID, &c.Name, &c.Overview, &c.PosterURL, &c.BackdropURL, &tmdbID, &c.MovieCount, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, err
		}
		if tmdbID.Valid {
			v := int(tmdbID.Int64)
			c.TMDBID = &v
		}
		cols = append(cols, c)
	}
	return cols, rows.Err()
}

func (d *DB) GetCollectionByID(ctx context.Context, collectionID int) (*Collection, []int, error) {
	var c Collection
	var tmdbID sql.NullInt64
	err := d.conn.QueryRowContext(ctx, `
		SELECT c.id, c.name, COALESCE(c.overview, ''), COALESCE(c.poster_url, ''), COALESCE(c.backdrop_url, ''),
		       c.tmdb_id, (SELECT COUNT(*) FROM movie_collections mc2 WHERE mc2.collection_id = c.id) AS movie_count,
		       c.created_at, c.updated_at
		FROM collections c
		WHERE c.id = ?
	`, collectionID).Scan(&c.ID, &c.Name, &c.Overview, &c.PosterURL, &c.BackdropURL, &tmdbID, &c.MovieCount, &c.CreatedAt, &c.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	if tmdbID.Valid {
		v := int(tmdbID.Int64)
		c.TMDBID = &v
	}

	rows, err := d.conn.QueryContext(ctx, `
		SELECT mc.movie_id
		FROM movie_collections mc
		LEFT JOIN movies m ON m.id = mc.movie_id
		WHERE mc.collection_id = ?
		ORDER BY COALESCE(NULLIF(m.release_date, ''), '9999-12-31') ASC, mc.sort_order ASC, mc.movie_id ASC
	`, collectionID)
	if err != nil {
		return &c, nil, err
	}
	defer rows.Close()

	var movieIDs []int
	for rows.Next() {
		var mid int
		if err := rows.Scan(&mid); err != nil {
			return &c, nil, err
		}
		movieIDs = append(movieIDs, mid)
	}
	return &c, movieIDs, rows.Err()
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
		movieID         sql.NullInt64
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
		&parsedTitle, &parsedYear, &movieID, &mf.MatchStatus, &mediainfoJSON,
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
	if movieID.Valid {
		m := int(movieID.Int64)
		mf.MovieID = &m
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

// MovieRecommendationRow holds movie summary and content features used by the recommendation engine.
type MovieRecommendationRow struct {
	ID           int
	Title        string
	Overview     string
	ReleaseDate  string
	VoteAverage  float64
	ImagesJSON   string
	CollectionID *int
	Genres       []string
	Directors    []string
	TopCast      []string
	Keywords     []string
}

// ListMoviesForRecommendation returns all cached movies with extracted metadata features.
func (d *DB) ListMoviesForRecommendation(ctx context.Context) ([]MovieRecommendationRow, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT m.id, COALESCE(m.title, ''), COALESCE(m.overview, ''), COALESCE(m.release_date, ''), COALESCE(m.data->>'vote_average', 0), m.data->'images',
		       (SELECT mc.collection_id FROM movie_collections mc WHERE mc.movie_id = m.id LIMIT 1), m.data
		FROM movies m
		ORDER BY m.created_at DESC, m.id DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type movieFeatureJSON struct {
		Genres []struct {
			Name string `json:"name"`
		} `json:"genres"`
		Cast []struct {
			Name string `json:"name"`
		} `json:"cast"`
		Crew []struct {
			Name string `json:"name"`
			Job  string `json:"job"`
		} `json:"crew"`
		Keywords []string `json:"keywords"`
	}

	var results []MovieRecommendationRow
	for rows.Next() {
		var r MovieRecommendationRow
		var voteAvg sql.NullFloat64
		var imagesJSON sql.NullString
		var collectionID sql.NullInt64
		var rawData string
		if err := rows.Scan(&r.ID, &r.Title, &r.Overview, &r.ReleaseDate, &voteAvg, &imagesJSON, &collectionID, &rawData); err != nil {
			return nil, err
		}
		if voteAvg.Valid {
			r.VoteAverage = voteAvg.Float64
		}
		if imagesJSON.Valid {
			r.ImagesJSON = imagesJSON.String
		}
		if collectionID.Valid {
			cid := int(collectionID.Int64)
			r.CollectionID = &cid
		}

		var feat movieFeatureJSON
		if rawData != "" && json.Unmarshal([]byte(rawData), &feat) == nil {
			for _, g := range feat.Genres {
				if g.Name != "" {
					r.Genres = append(r.Genres, g.Name)
				}
			}
			for _, cr := range feat.Crew {
				if strings.EqualFold(cr.Job, "Director") && cr.Name != "" {
					r.Directors = append(r.Directors, cr.Name)
				}
			}
			maxCast := 5
			if len(feat.Cast) < maxCast {
				maxCast = len(feat.Cast)
			}
			for i := 0; i < maxCast; i++ {
				if feat.Cast[i].Name != "" {
					r.TopCast = append(r.TopCast, feat.Cast[i].Name)
				}
			}
			for _, kw := range feat.Keywords {
				if trimmed := strings.TrimSpace(kw); trimmed != "" {
					r.Keywords = append(r.Keywords, trimmed)
				}
			}
		}

		results = append(results, r)
	}
	return results, rows.Err()
}
