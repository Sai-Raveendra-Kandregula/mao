package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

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

	return &DB{conn: db}, nil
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
	`
	_, err := db.Exec(schema)
	return err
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
	return err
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

type MovieSummaryRow struct {
	ID          int
	Title       string
	Overview    string
	ReleaseDate string
	VoteAverage float64
	ImagesJSON  string
}

func (d *DB) ListMovies(ctx context.Context, query string, limit, offset int) ([]MovieSummaryRow, error) {
	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	var sqlQuery string
	var args []interface{}

	if query != "" {
		sqlQuery = `
		SELECT id, title, overview, release_date, COALESCE(data->>'vote_average', 0), data->'images'
		FROM movies
		WHERE title LIKE ?
		ORDER BY updated_at DESC
		LIMIT ? OFFSET ?
		`
		args = append(args, "%"+query+"%", limit, offset)
	} else {
		sqlQuery = `
		SELECT id, title, overview, release_date, COALESCE(data->>'vote_average', 0), data->'images'
		FROM movies
		ORDER BY updated_at DESC
		LIMIT ? OFFSET ?
		`
		args = append(args, limit, offset)
	}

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
