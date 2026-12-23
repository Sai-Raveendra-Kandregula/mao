package db

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"time"
)

// ----------------------------------------------------------------------------
// Library Entity & Operations
// ----------------------------------------------------------------------------

const (
	LibraryTypeMovie = "movie"
	LibraryTypeTV    = "tv"
)

func normalizeLibraryType(libType string) (string, error) {
	if libType == "" {
		return LibraryTypeMovie, nil
	}
	switch libType {
	case LibraryTypeMovie, LibraryTypeTV:
		return libType, nil
	default:
		return "", fmt.Errorf("invalid library type %q: must be %q or %q", libType, LibraryTypeMovie, LibraryTypeTV)
	}
}

type Library struct {
	ID            int        `json:"id"`
	Name          string     `json:"name"`
	Path          string     `json:"path"`
	Type          string     `json:"type"`
	Enabled       bool       `json:"enabled"`
	LastScannedAt *time.Time `json:"last_scanned_at,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

func (d *DB) CreateLibrary(ctx context.Context, name, path string) (*Library, error) {
	return d.CreateLibraryWithType(ctx, name, path, LibraryTypeMovie)
}

func (d *DB) CreateLibraryWithType(ctx context.Context, name, path, libType string) (*Library, error) {
	normType, err := normalizeLibraryType(libType)
	if err != nil {
		return nil, err
	}
	cleanPath := filepath.Clean(path)
	res, err := d.conn.ExecContext(ctx,
		`INSERT INTO libraries (name, path, type, enabled) VALUES (?, ?, ?, 1)`,
		name, cleanPath, normType,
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
		`SELECT id, name, path, type, enabled, last_scanned_at, created_at, updated_at FROM libraries ORDER BY id ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var libs []Library
	for rows.Next() {
		var l Library
		var lastScanned sql.NullTime
		if err := rows.Scan(&l.ID, &l.Name, &l.Path, &l.Type, &l.Enabled, &lastScanned, &l.CreatedAt, &l.UpdatedAt); err != nil {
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
		`SELECT id, name, path, type, enabled, last_scanned_at, created_at, updated_at FROM libraries WHERE id = ?`,
		id,
	).Scan(&l.ID, &l.Name, &l.Path, &l.Type, &l.Enabled, &lastScanned, &l.CreatedAt, &l.UpdatedAt)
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
