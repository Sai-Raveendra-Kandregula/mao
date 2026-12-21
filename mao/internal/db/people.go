package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"
)

type PersonRecord struct {
	ID                 int
	Name               string
	Biography          *string
	Birthday           *string
	Deathday           *string
	PlaceOfBirth       *string
	KnownForDepartment *string
	ProfilePath        *string
	ProfileURL         *string
	Popularity         float64
	UpdatedAt          time.Time
}

func (d *DB) syncMoviePeople(ctx context.Context, movieID int, rawMovieJSON []byte) error {
	var payload struct {
		Credits struct {
			Cast []struct {
				ID int `json:"id"`
			} `json:"cast"`
			Crew []struct {
				ID int `json:"id"`
			} `json:"crew"`
		} `json:"credits"`
	}
	if err := json.Unmarshal(rawMovieJSON, &payload); err != nil {
		return err
	}

	tx, err := d.conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback()
	}()

	if _, err := tx.ExecContext(ctx, "DELETE FROM movie_people WHERE movie_id = ?", movieID); err != nil {
		return err
	}

	stmt, err := tx.PrepareContext(ctx, "INSERT OR IGNORE INTO movie_people (movie_id, person_id, role_type) VALUES (?, ?, ?)")
	if err != nil {
		return err
	}
	defer stmt.Close()

	for _, c := range payload.Credits.Cast {
		if c.ID > 0 {
			if _, err := stmt.ExecContext(ctx, movieID, c.ID, "cast"); err != nil {
				return err
			}
		}
	}
	for _, cr := range payload.Credits.Crew {
		if cr.ID > 0 {
			if _, err := stmt.ExecContext(ctx, movieID, cr.ID, "crew"); err != nil {
				return err
			}
		}
	}

	return tx.Commit()
}

func (d *DB) GetPersonByID(ctx context.Context, id int) (*PersonRecord, error) {
	var rec PersonRecord
	var bio, birthday, deathday, place, dept, profilePath, profileURL sql.NullString
	var pop sql.NullFloat64
	err := d.conn.QueryRowContext(ctx, `
		SELECT id, name, biography, birthday, deathday, place_of_birth,
		       known_for_department, profile_path, profile_url, popularity, updated_at
		FROM people
		WHERE id = ?
	`, id).Scan(
		&rec.ID, &rec.Name, &bio, &birthday, &deathday, &place,
		&dept, &profilePath, &profileURL, &pop, &rec.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	rec.Biography = nullStrPtr(bio)
	rec.Birthday = nullStrPtr(birthday)
	rec.Deathday = nullStrPtr(deathday)
	rec.PlaceOfBirth = nullStrPtr(place)
	rec.KnownForDepartment = nullStrPtr(dept)
	rec.ProfilePath = nullStrPtr(profilePath)
	rec.ProfileURL = nullStrPtr(profileURL)
	if pop.Valid {
		rec.Popularity = pop.Float64
	}
	return &rec, nil
}

func (d *DB) UpsertPerson(ctx context.Context, p *PersonRecord) error {
	_, err := d.conn.ExecContext(ctx, `
		INSERT INTO people (
			id, name, biography, birthday, deathday, place_of_birth,
			known_for_department, profile_path, profile_url, popularity, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(id) DO UPDATE SET
			name = excluded.name,
			biography = excluded.biography,
			birthday = excluded.birthday,
			deathday = excluded.deathday,
			place_of_birth = excluded.place_of_birth,
			known_for_department = excluded.known_for_department,
			profile_path = excluded.profile_path,
			profile_url = COALESCE(excluded.profile_url, people.profile_url),
			popularity = excluded.popularity,
			updated_at = CURRENT_TIMESTAMP
	`, p.ID, p.Name, p.Biography, p.Birthday, p.Deathday, p.PlaceOfBirth, p.KnownForDepartment, p.ProfilePath, p.ProfileURL, p.Popularity)
	return err
}

// GetBasicPersonFromMovies returns minimal person info from cached movie credits when TMDB is unavailable.
func (d *DB) GetBasicPersonFromMovies(ctx context.Context, personID int) (*PersonRecord, error) {
	var name string
	var profileURL sql.NullString
	var pop sql.NullFloat64

	err := d.conn.QueryRowContext(ctx, `
		SELECT
			j.value->>'name',
			j.value->>'profile_url',
			CAST(COALESCE(j.value->>'popularity', '0') AS REAL)
		FROM movie_people mp
		JOIN movies m ON m.id = mp.movie_id
		JOIN json_each(CASE WHEN mp.role_type = 'cast' THEN COALESCE(m.cast_json, '[]') ELSE COALESCE(m.crew_json, '[]') END) j
		WHERE mp.person_id = ?
		  AND CAST(j.value->>'id' AS INTEGER) = ?
		LIMIT 1
	`, personID, personID).Scan(&name, &profileURL, &pop)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	return &PersonRecord{
		ID:         personID,
		Name:       name,
		ProfileURL: nullStrPtr(profileURL),
		Popularity: pop.Float64,
	}, nil
}

func (d *DB) GetPersonProfileURLs(ctx context.Context, ids []int) (map[int]string, error) {
	out := make(map[int]string)
	if len(ids) == 0 {
		return out, nil
	}

	placeholders := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		placeholders[i] = "?"
		args[i] = id
	}

	query := `SELECT id, profile_url FROM people WHERE id IN (` + strings.Join(placeholders, ",") + `) AND profile_url IS NOT NULL AND profile_url != ''`
	rows, err := d.conn.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var id int
		var url string
		if err := rows.Scan(&id, &url); err != nil {
			return nil, err
		}
		out[id] = url
	}
	return out, rows.Err()
}

func nullStrPtr(ns sql.NullString) *string {
	if !ns.Valid || ns.String == "" {
		return nil
	}
	s := ns.String
	return &s
}
