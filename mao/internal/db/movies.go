package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"sort"
	"strings"
	"time"
)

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
	return d.ListFeaturedMoviesRawWithSeed(ctx, limit, time.Now().Format("2006-01-02"))
}

// ListFeaturedMoviesRawWithSeed returns featured movies rotated deterministically for the given dateKey (e.g. "2006-01-02")
// while preserving artwork quality tiers (backdrop+logo > backdrop-only > fallback).
func (d *DB) ListFeaturedMoviesRawWithSeed(ctx context.Context, limit int, dateKey string) ([][]byte, error) {
	if limit <= 0 {
		limit = 15
	}
	poolLimit := limit * 5
	if poolLimit < 50 {
		poolLimit = 50
	}

	rows, err := d.conn.QueryContext(ctx, `
		SELECT
			id,
			data,
			CASE WHEN COALESCE(data->'images'->>'backdrop_url', '') != '' THEN 0 ELSE 1 END AS no_backdrop,
			CASE WHEN COALESCE(data->'images'->>'logo_url', '') != '' THEN 0 ELSE 1 END AS no_logo
		FROM movies
		WHERE EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id)
		ORDER BY
			no_backdrop ASC,
			no_logo ASC,
			CAST(COALESCE(data->>'vote_average', 0) AS REAL) DESC,
			created_at DESC,
			id DESC
		LIMIT ?
	`, poolLimit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	type candidate struct {
		id    int
		raw   []byte
		tier  int
		score uint64
	}

	var candidates []candidate
	for rows.Next() {
		var id, noBackdrop, noLogo int
		var raw string
		if err := rows.Scan(&id, &raw, &noBackdrop, &noLogo); err != nil {
			return nil, err
		}
		h := fnv.New64a()
		_, _ = fmt.Fprintf(h, "%s:%d", dateKey, id)
		candidates = append(candidates, candidate{
			id:    id,
			raw:   []byte(raw),
			tier:  noBackdrop*2 + noLogo,
			score: h.Sum64(),
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].tier != candidates[j].tier {
			return candidates[i].tier < candidates[j].tier
		}
		if candidates[i].score != candidates[j].score {
			return candidates[i].score < candidates[j].score
		}
		return candidates[i].id < candidates[j].id
	})

	if len(candidates) > limit {
		candidates = candidates[:limit]
	}

	results := make([][]byte, 0, len(candidates))
	for _, c := range candidates {
		results = append(results, c.raw)
	}
	return results, nil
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
