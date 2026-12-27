package db

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"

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

	dsn := dbPath
	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	dsn += sep + "_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=cache_size(-64000)&_pragma=temp_store(MEMORY)"

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("failed to open sqlite db: %w", err)
	}
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(4)

	// Verify connection and ensure core pragmas are active
	if _, err := db.Exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL;"); err != nil {
		_ = db.Close()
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
		type TEXT NOT NULL DEFAULT 'movie' CHECK (type IN ('movie', 'tv')),
		enabled BOOLEAN NOT NULL DEFAULT 1,
		last_scanned_at DATETIME,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_libraries_path ON libraries(path);

	CREATE TABLE IF NOT EXISTS shows (
		id INTEGER PRIMARY KEY,
		data JSON NOT NULL,
		name TEXT GENERATED ALWAYS AS (data->>'name') STORED,
		overview TEXT GENERATED ALWAYS AS (data->>'overview') STORED,
		cast_json TEXT GENERATED ALWAYS AS (data->'credits'->>'cast') STORED,
		crew_json TEXT GENERATED ALWAYS AS (data->'credits'->>'crew') STORED,
		first_air_date TEXT GENERATED ALWAYS AS (data->>'first_air_date') STORED,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_shows_name ON shows(name);
	CREATE INDEX IF NOT EXISTS idx_shows_first_air_date ON shows(first_air_date);
	CREATE INDEX IF NOT EXISTS idx_shows_updated_at ON shows(updated_at);

	CREATE TABLE IF NOT EXISTS seasons (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
		season_number INTEGER NOT NULL,
		name TEXT,
		overview TEXT,
		poster_path TEXT,
		air_date TEXT,
		episode_count INTEGER NOT NULL DEFAULT 0,
		data JSON,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		UNIQUE (show_id, season_number)
	);
	CREATE INDEX IF NOT EXISTS idx_seasons_show_id ON seasons(show_id, season_number);

	CREATE TABLE IF NOT EXISTS episodes (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
		season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
		season_number INTEGER NOT NULL,
		episode_number INTEGER NOT NULL,
		name TEXT,
		overview TEXT,
		still_path TEXT,
		air_date TEXT,
		runtime INTEGER NOT NULL DEFAULT 0,
		data JSON,
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		UNIQUE (show_id, season_number, episode_number)
	);
	CREATE INDEX IF NOT EXISTS idx_episodes_show_season_ep ON episodes(show_id, season_number, episode_number);
	CREATE INDEX IF NOT EXISTS idx_episodes_season_id ON episodes(season_id, episode_number);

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

	CREATE TABLE IF NOT EXISTS episode_watch_progress (
		profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
		episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
		media_file_id INTEGER REFERENCES media_files(id) ON DELETE SET NULL,
		audio_track_id INTEGER NULL,
		subtitle_track_id INTEGER NULL,
		position_seconds INTEGER NOT NULL DEFAULT 0,
		duration_seconds INTEGER NOT NULL DEFAULT 0,
		completed BOOLEAN NOT NULL DEFAULT 0,
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY (profile_id, episode_id)
	);
	CREATE INDEX IF NOT EXISTS idx_episode_watch_progress_profile ON episode_watch_progress(profile_id, updated_at DESC);

	CREATE TABLE IF NOT EXISTS profile_show_reactions (
		profile_id INTEGER NOT NULL,
		show_id INTEGER NOT NULL,
		reaction TEXT NOT NULL CHECK (reaction IN ('dislike', 'like', 'love')),
		updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY (profile_id, show_id),
		FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE,
		FOREIGN KEY (show_id) REFERENCES shows(id) ON DELETE CASCADE
	);
	CREATE INDEX IF NOT EXISTS idx_profile_show_reactions_profile ON profile_show_reactions(profile_id);

	CREATE TABLE IF NOT EXISTS show_people (
		show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
		person_id INTEGER NOT NULL,
		role_type TEXT NOT NULL,
		PRIMARY KEY (show_id, person_id, role_type)
	);
	CREATE INDEX IF NOT EXISTS idx_show_people_person_id ON show_people(person_id);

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
	_, _ = db.Exec(`
		CREATE TABLE IF NOT EXISTS media_segments (
			media_file_id INTEGER NOT NULL,
			segment_type TEXT NOT NULL,
			start_seconds REAL NULL,
			end_seconds REAL NULL,
			source TEXT NOT NULL,
			updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY (media_file_id, segment_type),
			FOREIGN KEY (media_file_id) REFERENCES media_files(id) ON DELETE CASCADE
		);
	`)
	var userVersion int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&userVersion); err == nil && userVersion < 1 {
		var startNotNull int
		if err := db.QueryRow(`SELECT "notnull" FROM pragma_table_info('media_segments') WHERE name = 'start_seconds'`).Scan(&startNotNull); err == nil && startNotNull == 1 {
			_, _ = db.Exec(`
				CREATE TABLE media_segments_new (
					media_file_id INTEGER NOT NULL,
					segment_type TEXT NOT NULL,
					start_seconds REAL NULL,
					end_seconds REAL NULL,
					source TEXT NOT NULL,
					updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
					PRIMARY KEY (media_file_id, segment_type),
					FOREIGN KEY (media_file_id) REFERENCES media_files(id) ON DELETE CASCADE
				);
				INSERT INTO media_segments_new (media_file_id, segment_type, start_seconds, end_seconds, source, updated_at)
				SELECT media_file_id, segment_type, start_seconds, end_seconds, source, updated_at FROM media_segments;
				DROP TABLE media_segments;
				ALTER TABLE media_segments_new RENAME TO media_segments;
			`)
		}
		_, _ = db.Exec(`PRAGMA user_version = 1`)
	}
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&userVersion); err == nil && userVersion < 2 {
		_, _ = db.Exec(`ALTER TABLE libraries ADD COLUMN type TEXT NOT NULL DEFAULT 'movie'`)
		_, _ = db.Exec(`ALTER TABLE media_files ADD COLUMN episode_id INTEGER NULL REFERENCES episodes(id) ON DELETE SET NULL`)
		_, _ = db.Exec(`ALTER TABLE media_files ADD COLUMN parsed_season INTEGER NULL`)
		_, _ = db.Exec(`ALTER TABLE media_files ADD COLUMN parsed_episode INTEGER NULL`)
		_, _ = db.Exec(`ALTER TABLE activity_logs ADD COLUMN show_id INTEGER NULL REFERENCES shows(id) ON DELETE SET NULL`)
		_, _ = db.Exec(`ALTER TABLE activity_logs ADD COLUMN episode_id INTEGER NULL REFERENCES episodes(id) ON DELETE SET NULL`)
		_, _ = db.Exec(`CREATE INDEX IF NOT EXISTS idx_media_files_episode_id ON media_files(episode_id)`)
		_, _ = db.Exec(`PRAGMA user_version = 2`)
	}
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&userVersion); err == nil && userVersion < 3 {
		_, _ = db.Exec(`CREATE INDEX IF NOT EXISTS idx_media_segments_lookup ON media_segments(media_file_id, segment_type)`)
		_, _ = db.Exec(`CREATE INDEX IF NOT EXISTS idx_movies_vote_average ON movies(vote_average DESC)`)
		_, _ = db.Exec(`CREATE INDEX IF NOT EXISTS idx_shows_vote_average ON shows(vote_average DESC)`)
		_, _ = db.Exec(`PRAGMA user_version = 3`)
	}
	_, _ = db.Exec(`
		INSERT OR IGNORE INTO media_segments (media_file_id, segment_type, start_seconds, end_seconds, source)
		SELECT id, 'credits', credits_start_seconds, credits_end_seconds, COALESCE(NULLIF(credits_source, ''), 'manual')
		FROM media_files
		WHERE credits_start_seconds IS NOT NULL;
	`)

	return nil
}
