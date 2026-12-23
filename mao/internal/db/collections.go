package db

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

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
