package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
)

const (
	ReactionDislike = "dislike"
	ReactionLike    = "like"
	ReactionLove    = "love"
)

// IsValidMovieReaction reports whether r is a supported profile reaction value.
func IsValidMovieReaction(r string) bool {
	switch r {
	case ReactionDislike, ReactionLike, ReactionLove:
		return true
	default:
		return false
	}
}

// SetProfileMovieReaction upserts a profile's reaction (dislike, like, love) for a movie.
func (d *DB) SetProfileMovieReaction(ctx context.Context, profileID, movieID int, reaction string) error {
	norm := strings.TrimSpace(strings.ToLower(reaction))
	if !IsValidMovieReaction(norm) {
		return fmt.Errorf("invalid reaction %q", reaction)
	}
	_, err := d.conn.ExecContext(ctx, `
		INSERT INTO profile_movie_reactions (profile_id, movie_id, reaction, updated_at)
		VALUES (?, ?, ?, CURRENT_TIMESTAMP)
		ON CONFLICT(profile_id, movie_id) DO UPDATE SET
			reaction = excluded.reaction,
			updated_at = CURRENT_TIMESTAMP
	`, profileID, movieID, norm)
	return err
}

// DeleteProfileMovieReaction removes a profile's reaction for a movie.
func (d *DB) DeleteProfileMovieReaction(ctx context.Context, profileID, movieID int) error {
	_, err := d.conn.ExecContext(ctx, `
		DELETE FROM profile_movie_reactions
		WHERE profile_id = ? AND movie_id = ?
	`, profileID, movieID)
	return err
}

// GetProfileMovieReaction returns the profile's reaction for a movie, or "" if none is set.
func (d *DB) GetProfileMovieReaction(ctx context.Context, profileID, movieID int) (string, error) {
	var reaction string
	err := d.conn.QueryRowContext(ctx, `
		SELECT reaction
		FROM profile_movie_reactions
		WHERE profile_id = ? AND movie_id = ?
	`, profileID, movieID).Scan(&reaction)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return reaction, nil
}

// ListProfileMovieReactions returns a map of movieID -> reaction for the given profile.
func (d *DB) ListProfileMovieReactions(ctx context.Context, profileID int) (map[int]string, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT movie_id, reaction
		FROM profile_movie_reactions
		WHERE profile_id = ?
	`, profileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	reactions := make(map[int]string)
	for rows.Next() {
		var movieID int
		var reaction string
		if err := rows.Scan(&movieID, &reaction); err != nil {
			return nil, err
		}
		reactions[movieID] = reaction
	}
	return reactions, rows.Err()
}
