package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"
)

var (
	ErrNotFound       = errors.New("resource not found")
	ErrCannotDeleteLastAdmin = errors.New("cannot delete the last admin user")
	ErrUsernameTaken  = errors.New("username is already taken")
)

type User struct {
	ID           int       `json:"id"`
	Username     string    `json:"username"`
	PasswordHash string    `json:"-"`
	IsAdmin      bool      `json:"is_admin"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type SubtitlePreferences struct {
	Style              string   `json:"style"`
	BgTransparency     int      `json:"bg_transparency"`
	PreferredLanguages []string `json:"preferred_languages"`
	PreferSDH          bool     `json:"prefer_sdh"`
}

func NormalizeSubtitlePreferences(p *SubtitlePreferences) *SubtitlePreferences {
	if p == nil {
		return nil
	}
	out := &SubtitlePreferences{
		Style:              p.Style,
		BgTransparency:     p.BgTransparency,
		PreferredLanguages: p.PreferredLanguages,
		PreferSDH:          p.PreferSDH,
	}
	if out.Style != "yellow_on_black" {
		out.Style = "white_on_black"
	}
	if out.BgTransparency < 0 {
		out.BgTransparency = 0
	} else if out.BgTransparency > 100 {
		out.BgTransparency = 100
	} else {
		out.BgTransparency = ((out.BgTransparency + 10) / 20) * 20
	}
	if out.PreferredLanguages == nil {
		out.PreferredLanguages = []string{}
	}
	return out
}

type Profile struct {
	ID              int                  `json:"id"`
	Name            string               `json:"name"`
	AvatarColor     string               `json:"avatar_color"`
	AvatarIcon      string               `json:"avatar_icon"`
	AvatarImagePath *string              `json:"avatar_image_path,omitempty"`
	IsAdmin         bool                 `json:"is_admin"`
	HasPIN          bool                 `json:"has_pin"`
	PINHash         *string              `json:"-"`
	SubtitlePrefs   *SubtitlePreferences `json:"subtitle_preferences,omitempty"`
	CreatedAt       time.Time            `json:"created_at"`
	UpdatedAt       time.Time            `json:"updated_at"`
}

type Session struct {
	ID         string     `json:"id"`
	UserID     int        `json:"user_id"`
	ProfileID  *int       `json:"profile_id,omitempty"`
	DeviceName string     `json:"device_name"`
	DeviceType string     `json:"device_type"`
	IPAddress  string     `json:"ip_address"`
	ExpiresAt  time.Time  `json:"expires_at"`
	CreatedAt  time.Time  `json:"created_at"`
}

type WatchProgressRow struct {
	ProfileID       int       `json:"profile_id"`
	MovieID         int       `json:"movie_id"`
	MediaFileID     *int      `json:"media_file_id,omitempty"`
	AudioTrackID    *int      `json:"audio_track_id,omitempty"`
	SubtitleTrackID *int      `json:"subtitle_track_id,omitempty"`
	PositionSeconds int       `json:"position_seconds"`
	DurationSeconds int       `json:"duration_seconds"`
	Completed       bool      `json:"completed"`
	UpdatedAt       time.Time `json:"updated_at"`
	// Joined fields for continue watching cards
	Title       string  `json:"title,omitempty"`
	Overview    string  `json:"overview,omitempty"`
	PosterPath  *string `json:"poster_path,omitempty"`
	ReleaseDate string  `json:"release_date,omitempty"`
	VoteAverage float64 `json:"vote_average,omitempty"`
	ImagesJSON  string  `json:"images_json,omitempty"`
}

// GetConfig returns a configuration value by key.
func (d *DB) GetConfig(ctx context.Context, key string) (string, error) {
	var val string
	err := d.conn.QueryRowContext(ctx, "SELECT value FROM server_config WHERE key = ?", key).Scan(&val)
	if err == sql.ErrNoRows {
		return "", ErrNotFound
	}
	return val, err
}

// SetConfig sets or updates a configuration value.
func (d *DB) SetConfig(ctx context.Context, key, value string) error {
	query := `
	INSERT INTO server_config (key, value, updated_at)
	VALUES (?, ?, CURRENT_TIMESTAMP)
	ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
	`
	_, err := d.conn.ExecContext(ctx, query, key, value)
	return err
}

// GetCompletionThreshold returns the configured completion percentage (default 90).
func (d *DB) GetCompletionThreshold(ctx context.Context) int {
	val, err := d.GetConfig(ctx, "completion_threshold_percent")
	if err == nil {
		if n, parseErr := strconv.Atoi(val); parseErr == nil && n >= 1 && n <= 100 {
			return n
		}
	}
	return 90
}

// GetWatchAgainCooldownDays returns the configured cooldown in days before completed titles reappear in Watch Again (default 7).
func (d *DB) GetWatchAgainCooldownDays(ctx context.Context) int {
	val, err := d.GetConfig(ctx, "watch_again_cooldown_days")
	if err == nil {
		if n, parseErr := strconv.Atoi(val); parseErr == nil && n >= 0 && n <= 365 {
			return n
		}
	}
	return 7
}

// GetShowSingleItemCollections returns whether collections with only 1 item should be served (default false).
func (d *DB) GetShowSingleItemCollections(ctx context.Context) bool {
	val, err := d.GetConfig(ctx, "show_single_item_collections")
	return err == nil && val == "true"
}

// IsServerSetup checks whether any user accounts exist.
func (d *DB) IsServerSetup(ctx context.Context) (bool, error) {
	var count int
	err := d.conn.QueryRowContext(ctx, "SELECT COUNT(*) FROM users").Scan(&count)
	return count > 0, err
}

// CreateAdminSetup sets up the initial server configuration, admin user account, and primary profile in one transaction.
func (d *DB) CreateAdminSetup(
	ctx context.Context,
	serverName string,
	username string,
	passwordHash string,
	profileName string,
	pinHash *string,
) (*User, *Profile, error) {
	tx, err := d.conn.BeginTx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()

	// 1. Ensure no users exist yet
	var count int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM users").Scan(&count); err != nil {
		return nil, nil, err
	}
	if count > 0 {
		return nil, nil, errors.New("server is already setup")
	}

	// 2. Set server name in config
	if serverName != "" {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO server_config (key, value, updated_at) VALUES ('server_name', ?, CURRENT_TIMESTAMP)
			ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
		`, serverName)
		if err != nil {
			return nil, nil, fmt.Errorf("failed to save server name: %w", err)
		}
	}

	// 3. Create Admin user
	res, err := tx.ExecContext(ctx, `
		INSERT INTO users (username, password_hash, is_admin) VALUES (?, ?, 1)
	`, username, passwordHash)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to create admin user: %w", err)
	}
	userID, err := res.LastInsertId()
	if err != nil {
		return nil, nil, err
	}

	// 4. Create primary Admin profile
	res, err = tx.ExecContext(ctx, `
		INSERT INTO profiles (name, avatar_color, avatar_icon, is_admin, pin_hash)
		VALUES (?, '#6366f1', 'user', 1, ?)
	`, profileName, pinHash)
	if err != nil {
		return nil, nil, fmt.Errorf("failed to create primary profile: %w", err)
	}
	profileID, err := res.LastInsertId()
	if err != nil {
		return nil, nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, nil, err
	}

	user := &User{
		ID:        int(userID),
		Username:  username,
		IsAdmin:   true,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}
	profile := &Profile{
		ID:          int(profileID),
		Name:        profileName,
		AvatarColor: "#6366f1",
		AvatarIcon:  "user",
		IsAdmin:     true,
		HasPIN:      pinHash != nil && *pinHash != "",
		PINHash:     pinHash,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}

	return user, profile, nil
}

// GetUserByUsername finds a user by username.
func (d *DB) GetUserByUsername(ctx context.Context, username string) (*User, error) {
	row := d.conn.QueryRowContext(ctx, `
		SELECT id, username, password_hash, is_admin, created_at, updated_at
		FROM users WHERE username = ?
	`, username)

	var u User
	var createdAt, updatedAt string
	err := row.Scan(&u.ID, &u.Username, &u.PasswordHash, &u.IsAdmin, &createdAt, &updatedAt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	u.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
	u.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
	return &u, nil
}

// GetUserByID finds a user by ID.
func (d *DB) GetUserByID(ctx context.Context, id int) (*User, error) {
	row := d.conn.QueryRowContext(ctx, `
		SELECT id, username, password_hash, is_admin, created_at, updated_at
		FROM users WHERE id = ?
	`, id)

	var u User
	var createdAt, updatedAt string
	err := row.Scan(&u.ID, &u.Username, &u.PasswordHash, &u.IsAdmin, &createdAt, &updatedAt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	u.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
	u.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
	return &u, nil
}

// ListUsers returns all user accounts.
func (d *DB) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT id, username, is_admin, created_at, updated_at
		FROM users ORDER BY id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []User
	for rows.Next() {
		var u User
		var createdAt, updatedAt string
		if err := rows.Scan(&u.ID, &u.Username, &u.IsAdmin, &createdAt, &updatedAt); err != nil {
			return nil, err
		}
		u.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		u.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
		users = append(users, u)
	}
	return users, rows.Err()
}

// CreateUser creates a new user account.
func (d *DB) CreateUser(ctx context.Context, username, passwordHash string, isAdmin bool) (*User, error) {
	res, err := d.conn.ExecContext(ctx, `
		INSERT INTO users (username, password_hash, is_admin) VALUES (?, ?, ?)
	`, username, passwordHash, isAdmin)
	if err != nil {
		return nil, fmt.Errorf("failed to insert user: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return &User{
		ID:        int(id),
		Username:  username,
		IsAdmin:   isAdmin,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}, nil
}

// UpdateUser updates user account properties.
func (d *DB) UpdateUser(ctx context.Context, id int, passwordHash *string, isAdmin *bool) error {
	tx, err := d.conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// If removing admin status, check that at least one other admin exists
	if isAdmin != nil && !*isAdmin {
		var adminCount int
		err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM users WHERE is_admin = 1 AND id != ?", id).Scan(&adminCount)
		if err != nil {
			return err
		}
		if adminCount == 0 {
			return ErrCannotDeleteLastAdmin
		}
	}

	if passwordHash != nil && isAdmin != nil {
		_, err = tx.ExecContext(ctx, `
			UPDATE users SET password_hash = ?, is_admin = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
		`, *passwordHash, *isAdmin, id)
	} else if passwordHash != nil {
		_, err = tx.ExecContext(ctx, `
			UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
		`, *passwordHash, id)
	} else if isAdmin != nil {
		_, err = tx.ExecContext(ctx, `
			UPDATE users SET is_admin = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
		`, *isAdmin, id)
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

// DeleteUser deletes a user account (preventing deletion of the last admin).
func (d *DB) DeleteUser(ctx context.Context, id int) error {
	tx, err := d.conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var isAdmin bool
	err = tx.QueryRowContext(ctx, "SELECT is_admin FROM users WHERE id = ?", id).Scan(&isAdmin)
	if err == sql.ErrNoRows {
		return ErrNotFound
	}
	if err != nil {
		return err
	}

	if isAdmin {
		var adminCount int
		err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM users WHERE is_admin = 1 AND id != ?", id).Scan(&adminCount)
		if err != nil {
			return err
		}
		if adminCount == 0 {
			return ErrCannotDeleteLastAdmin
		}
	}

	_, err = tx.ExecContext(ctx, "DELETE FROM users WHERE id = ?", id)
	if err != nil {
		return err
	}
	return tx.Commit()
}

// ListProfiles returns all viewer profiles.
func (d *DB) ListProfiles(ctx context.Context) ([]Profile, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT id, name, avatar_color, avatar_icon, avatar_image_path, is_admin,
		       (pin_hash IS NOT NULL AND pin_hash != '') AS has_pin,
		       subtitle_prefs_json, created_at, updated_at
		FROM profiles ORDER BY id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var profiles []Profile
	for rows.Next() {
		var p Profile
		var subPrefsJSON sql.NullString
		var createdAt, updatedAt string
		if err := rows.Scan(
			&p.ID, &p.Name, &p.AvatarColor, &p.AvatarIcon, &p.AvatarImagePath,
			&p.IsAdmin, &p.HasPIN, &subPrefsJSON, &createdAt, &updatedAt,
		); err != nil {
			return nil, err
		}
		if subPrefsJSON.Valid && subPrefsJSON.String != "" {
			var sp SubtitlePreferences
			if json.Unmarshal([]byte(subPrefsJSON.String), &sp) == nil {
				p.SubtitlePrefs = NormalizeSubtitlePreferences(&sp)
			}
		}
		p.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
		p.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
		profiles = append(profiles, p)
	}
	return profiles, rows.Err()
}

// GetProfileByID returns a single viewer profile with PIN hash for verification.
func (d *DB) GetProfileByID(ctx context.Context, id int) (*Profile, error) {
	row := d.conn.QueryRowContext(ctx, `
		SELECT id, name, avatar_color, avatar_icon, avatar_image_path, is_admin,
		       pin_hash, (pin_hash IS NOT NULL AND pin_hash != '') AS has_pin,
		       subtitle_prefs_json, created_at, updated_at
		FROM profiles WHERE id = ?
	`, id)

	var p Profile
	var subPrefsJSON sql.NullString
	var createdAt, updatedAt string
	err := row.Scan(
		&p.ID, &p.Name, &p.AvatarColor, &p.AvatarIcon, &p.AvatarImagePath,
		&p.IsAdmin, &p.PINHash, &p.HasPIN, &subPrefsJSON, &createdAt, &updatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if subPrefsJSON.Valid && subPrefsJSON.String != "" {
		var sp SubtitlePreferences
		if json.Unmarshal([]byte(subPrefsJSON.String), &sp) == nil {
			p.SubtitlePrefs = NormalizeSubtitlePreferences(&sp)
		}
	}
	p.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)
	p.UpdatedAt, _ = time.Parse(time.RFC3339, updatedAt)
	return &p, nil
}

// CreateProfile creates a new viewer profile.
func (d *DB) CreateProfile(
	ctx context.Context,
	name string,
	avatarColor string,
	avatarIcon string,
	isAdmin bool,
	pinHash *string,
) (*Profile, error) {
	if avatarColor == "" {
		avatarColor = "#3b82f6"
	}
	if avatarIcon == "" {
		avatarIcon = "user"
	}

	res, err := d.conn.ExecContext(ctx, `
		INSERT INTO profiles (name, avatar_color, avatar_icon, is_admin, pin_hash)
		VALUES (?, ?, ?, ?, ?)
	`, name, avatarColor, avatarIcon, isAdmin, pinHash)
	if err != nil {
		return nil, fmt.Errorf("failed to insert profile: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}

	return &Profile{
		ID:          int(id),
		Name:        name,
		AvatarColor: avatarColor,
		AvatarIcon:  avatarIcon,
		IsAdmin:     isAdmin,
		HasPIN:      pinHash != nil && *pinHash != "",
		PINHash:     pinHash,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}, nil
}

// UpdateProfile updates profile details or changes/removes the PIN.
func (d *DB) UpdateProfile(
	ctx context.Context,
	id int,
	name *string,
	avatarColor *string,
	avatarIcon *string,
	isAdmin *bool,
	pinHash *string,
	clearPIN bool,
	subtitlePrefs *SubtitlePreferences,
) error {
	p, err := d.GetProfileByID(ctx, id)
	if err != nil {
		return err
	}

	targetName := p.Name
	if name != nil {
		targetName = *name
	}
	targetColor := p.AvatarColor
	if avatarColor != nil {
		targetColor = *avatarColor
	}
	targetIcon := p.AvatarIcon
	if avatarIcon != nil {
		targetIcon = *avatarIcon
	}
	targetAdmin := p.IsAdmin
	if isAdmin != nil {
		targetAdmin = *isAdmin
	}
	var targetPIN *string = p.PINHash
	if clearPIN {
		targetPIN = nil
	} else if pinHash != nil {
		targetPIN = pinHash
	}

	targetPrefs := p.SubtitlePrefs
	if subtitlePrefs != nil {
		targetPrefs = NormalizeSubtitlePreferences(subtitlePrefs)
	}
	var targetPrefsJSON *string
	if targetPrefs != nil {
		if b, mErr := json.Marshal(targetPrefs); mErr == nil {
			s := string(b)
			targetPrefsJSON = &s
		}
	}

	_, err = d.conn.ExecContext(ctx, `
		UPDATE profiles
		SET name = ?, avatar_color = ?, avatar_icon = ?, is_admin = ?, pin_hash = ?, subtitle_prefs_json = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, targetName, targetColor, targetIcon, targetAdmin, targetPIN, targetPrefsJSON, id)
	return err
}

// DeleteProfile deletes a viewer profile and cascades deletion of its watch progress.
func (d *DB) DeleteProfile(ctx context.Context, id int) error {
	res, err := d.conn.ExecContext(ctx, "DELETE FROM profiles WHERE id = ?", id)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return ErrNotFound
	}
	return nil
}

// CreateSession records an active device/user session token.
func (d *DB) CreateSession(
	ctx context.Context,
	token string,
	userID int,
	profileID *int,
	deviceName string,
	deviceType string,
	ipAddress string,
	expiresAt time.Time,
) error {
	_, err := d.conn.ExecContext(ctx, `
		INSERT INTO sessions (id, user_id, profile_id, device_name, device_type, ip_address, expires_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, token, userID, profileID, deviceName, deviceType, ipAddress, expiresAt.Format(time.RFC3339))
	return err
}

// GetSession retrieves a session along with its associated user and active profile.
func (d *DB) GetSession(ctx context.Context, token string) (*Session, *User, *Profile, error) {
	row := d.conn.QueryRowContext(ctx, `
		SELECT s.id, s.user_id, s.profile_id, s.device_name, s.device_type, s.ip_address, s.expires_at, s.created_at,
		       u.id, u.username, u.is_admin,
		       p.id, p.name, p.avatar_color, p.avatar_icon, p.is_admin, (p.pin_hash IS NOT NULL AND p.pin_hash != ''), p.subtitle_prefs_json
		FROM sessions s
		JOIN users u ON s.user_id = u.id
		LEFT JOIN profiles p ON s.profile_id = p.id
		WHERE s.id = ?
	`, token)

	var s Session
	var u User
	var expiresAt, createdAt string
	var pID sql.NullInt64
	var pName, pColor, pIcon, pSubPrefsJSON sql.NullString
	var pIsAdmin, pHasPIN sql.NullBool

	err := row.Scan(
		&s.ID, &s.UserID, &s.ProfileID, &s.DeviceName, &s.DeviceType, &s.IPAddress, &expiresAt, &createdAt,
		&u.ID, &u.Username, &u.IsAdmin,
		&pID, &pName, &pColor, &pIcon, &pIsAdmin, &pHasPIN, &pSubPrefsJSON,
	)
	if err == sql.ErrNoRows {
		return nil, nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, nil, err
	}

	s.ExpiresAt, _ = time.Parse(time.RFC3339, expiresAt)
	s.CreatedAt, _ = time.Parse(time.RFC3339, createdAt)

	// Check expiry
	if time.Now().After(s.ExpiresAt) {
		_ = d.DeleteSession(ctx, token)
		return nil, nil, nil, ErrNotFound
	}

	var activeProfile *Profile
	if pID.Valid {
		var subPrefs *SubtitlePreferences
		if pSubPrefsJSON.Valid && pSubPrefsJSON.String != "" {
			var sp SubtitlePreferences
			if json.Unmarshal([]byte(pSubPrefsJSON.String), &sp) == nil {
				subPrefs = NormalizeSubtitlePreferences(&sp)
			}
		}
		activeProfile = &Profile{
			ID:            int(pID.Int64),
			Name:          pName.String,
			AvatarColor:   pColor.String,
			AvatarIcon:    pIcon.String,
			IsAdmin:       pIsAdmin.Bool,
			HasPIN:        pHasPIN.Bool,
			SubtitlePrefs: subPrefs,
		}
	}

	return &s, &u, activeProfile, nil
}

// UpdateSessionProfile switches the active profile on an existing session.
func (d *DB) UpdateSessionProfile(ctx context.Context, sessionID string, profileID *int) error {
	_, err := d.conn.ExecContext(ctx, `
		UPDATE sessions SET profile_id = ? WHERE id = ?
	`, profileID, sessionID)
	return err
}

// DeleteSession revokes a single session token.
func (d *DB) DeleteSession(ctx context.Context, token string) error {
	_, err := d.conn.ExecContext(ctx, "DELETE FROM sessions WHERE id = ?", token)
	return err
}

// DeleteProfileSessions revokes all sessions associated with a profile (e.g. when PIN is changed).
func (d *DB) DeleteProfileSessions(ctx context.Context, profileID int) error {
	_, err := d.conn.ExecContext(ctx, "UPDATE sessions SET profile_id = NULL WHERE profile_id = ?", profileID)
	return err
}

// DeleteExpiredSessions purges all expired sessions and returns the number of rows removed.
func (d *DB) DeleteExpiredSessions(ctx context.Context) (int64, error) {
	res, err := d.conn.ExecContext(ctx, "DELETE FROM sessions WHERE julianday(expires_at) <= julianday(?)", time.Now().UTC().Format(time.RFC3339))
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

const watchSessionGap = 30 * time.Minute

// ProfileMovieWatchStat summarizes watch history for a single movie within a profile.
type ProfileMovieWatchStat struct {
	MovieID          int
	WatchCount       int
	CompletedCount   int
	MaxProgressRatio float64
	LastWatchedAt    time.Time
	IsInProgress     bool
}

// SaveWatchProgress updates or inserts the watch position for a profile and movie,
// and records or updates the active watch_history session.
func (d *DB) SaveWatchProgress(
	ctx context.Context,
	profileID int,
	movieID int,
	mediaFileID *int,
	audioTrackID *int,
	subtitleTrackID *int,
	positionSeconds int,
	durationSeconds int,
	completed bool,
) error {
	tx, err := d.conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	query := `
	INSERT INTO watch_progress (profile_id, movie_id, media_file_id, audio_track_id, subtitle_track_id, position_seconds, duration_seconds, completed, updated_at)
	VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
	ON CONFLICT(profile_id, movie_id) DO UPDATE SET
		media_file_id = coalesce(excluded.media_file_id, watch_progress.media_file_id),
		audio_track_id = coalesce(excluded.audio_track_id, watch_progress.audio_track_id),
		subtitle_track_id = excluded.subtitle_track_id,
		position_seconds = excluded.position_seconds,
		duration_seconds = excluded.duration_seconds,
		completed = excluded.completed,
		updated_at = CURRENT_TIMESTAMP;
	`
	if _, err := tx.ExecContext(ctx, query, profileID, movieID, mediaFileID, audioTrackID, subtitleTrackID, positionSeconds, durationSeconds, completed); err != nil {
		return err
	}

	var prevID int
	var prevPos int
	var prevCompleted bool
	var prevLastWatched string
	histErr := tx.QueryRowContext(ctx, `
		SELECT id, position_seconds, completed, last_watched_at
		FROM watch_history
		WHERE profile_id = ? AND movie_id = ?
		ORDER BY last_watched_at DESC, id DESC
		LIMIT 1
	`, profileID, movieID).Scan(&prevID, &prevPos, &prevCompleted, &prevLastWatched)

	reuseSession := false
	if histErr == nil {
		lastTime := parseSQLiteTime(prevLastWatched)
		restartedAfterComplete := prevCompleted && !completed && positionSeconds < prevPos
		if !lastTime.IsZero() && time.Since(lastTime) <= watchSessionGap && !restartedAfterComplete {
			reuseSession = true
		}
	} else if histErr != sql.ErrNoRows {
		return histErr
	}

	if reuseSession {
		mergedCompleted := prevCompleted || completed
		watchedDelta := 0
		if d := positionSeconds - prevPos; d > 0 && d <= 60 {
			watchedDelta = d
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE watch_history
			SET media_file_id = coalesce(?, media_file_id),
			    position_seconds = ?,
			    duration_seconds = ?,
			    watched_seconds = watched_seconds + ?,
			    completed = ?,
			    last_watched_at = CURRENT_TIMESTAMP
			WHERE id = ?
		`, mediaFileID, positionSeconds, durationSeconds, watchedDelta, mergedCompleted, prevID); err != nil {
			return err
		}
	} else {
		initialWatched := 0
		if positionSeconds > 0 && positionSeconds <= 60 {
			initialWatched = positionSeconds
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO watch_history (profile_id, movie_id, media_file_id, position_seconds, duration_seconds, watched_seconds, completed)
			VALUES (?, ?, ?, ?, ?, ?, ?)
		`, profileID, movieID, mediaFileID, positionSeconds, durationSeconds, initialWatched, completed); err != nil {
			return err
		}
	}

	return tx.Commit()
}

// ListProfileWatchStats returns per-movie watch history aggregates strictly scoped to profileID.
func (d *DB) ListProfileWatchStats(ctx context.Context, profileID int) ([]ProfileMovieWatchStat, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT
			wh.movie_id,
			COUNT(*) AS watch_count,
			SUM(CASE WHEN wh.completed = 1 THEN 1 ELSE 0 END) AS completed_count,
			MAX(CASE
				WHEN wh.duration_seconds > 0 THEN MIN(1.0, CAST(wh.position_seconds AS REAL) / wh.duration_seconds)
				ELSE 0.0
			END) AS max_progress_ratio,
			MAX(wh.last_watched_at) AS last_watched_at,
			COALESCE(MAX(CASE WHEN wp.completed = 0 AND wp.position_seconds > 0 THEN 1 ELSE 0 END), 0) AS is_in_progress
		FROM watch_history wh
		LEFT JOIN watch_progress wp
			ON wp.profile_id = wh.profile_id AND wp.movie_id = wh.movie_id
		WHERE wh.profile_id = ?
		GROUP BY wh.movie_id
		ORDER BY last_watched_at DESC
	`, profileID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var stats []ProfileMovieWatchStat
	for rows.Next() {
		var s ProfileMovieWatchStat
		var lastWatched string
		var inProgressInt int
		if err := rows.Scan(&s.MovieID, &s.WatchCount, &s.CompletedCount, &s.MaxProgressRatio, &lastWatched, &inProgressInt); err != nil {
			return nil, err
		}
		s.LastWatchedAt = parseSQLiteTime(lastWatched)
		s.IsInProgress = inProgressInt == 1
		stats = append(stats, s)
	}
	return stats, rows.Err()
}

// GetWatchProgress fetches current playback progress for a profile and movie.
func (d *DB) GetWatchProgress(ctx context.Context, profileID, movieID int) (*WatchProgressRow, error) {
	row := d.conn.QueryRowContext(ctx, `
		SELECT profile_id, movie_id, media_file_id, audio_track_id, subtitle_track_id, position_seconds, duration_seconds, completed, updated_at
		FROM watch_progress
		WHERE profile_id = ? AND movie_id = ?
	`, profileID, movieID)

	var w WatchProgressRow
	var updatedAt string
	err := row.Scan(&w.ProfileID, &w.MovieID, &w.MediaFileID, &w.AudioTrackID, &w.SubtitleTrackID, &w.PositionSeconds, &w.DurationSeconds, &w.Completed, &updatedAt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	w.UpdatedAt = parseSQLiteTime(updatedAt)
	return &w, nil
}

func parseSQLiteTime(s string) time.Time {
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t
	}
	if t, err := time.Parse("2006-01-02 15:04:05", s); err == nil {
		return t
	}
	return time.Time{}
}

// ListProfileWatchProgress returns recent in-progress titles for Continue Watching.
func (d *DB) ListProfileWatchProgress(ctx context.Context, profileID, limit int) ([]WatchProgressRow, error) {
	if limit <= 0 {
		limit = 20
	}

	query := `
	SELECT wp.profile_id, wp.movie_id, wp.media_file_id, wp.audio_track_id, wp.subtitle_track_id, wp.position_seconds, wp.duration_seconds, wp.completed, wp.updated_at,
	       COALESCE(m.title, '') AS title,
	       COALESCE(m.data->>'overview', '') AS overview,
	       COALESCE(m.data->'images'->>'poster_thumb_url', m.data->'images'->>'poster_url', m.data->>'poster_path') AS poster_url,
	       COALESCE(m.release_date, '') AS release_date,
	       COALESCE(m.data->>'vote_average', 0) AS vote_average,
	       COALESCE(m.data->'images', '{}') AS images_json
	FROM watch_progress wp
	JOIN movies m ON wp.movie_id = m.id
	WHERE wp.profile_id = ? AND wp.completed = 0 AND wp.position_seconds > 0
	ORDER BY wp.updated_at DESC
	LIMIT ?
	`
	rows, err := d.conn.QueryContext(ctx, query, profileID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []WatchProgressRow
	for rows.Next() {
		var w WatchProgressRow
		var updatedAt string
		var voteAvg sql.NullFloat64
		var imagesJSON sql.NullString
		if err := rows.Scan(
			&w.ProfileID, &w.MovieID, &w.MediaFileID, &w.AudioTrackID, &w.SubtitleTrackID, &w.PositionSeconds, &w.DurationSeconds, &w.Completed, &updatedAt,
			&w.Title, &w.Overview, &w.PosterPath, &w.ReleaseDate, &voteAvg, &imagesJSON,
		); err != nil {
			return nil, err
		}
		if voteAvg.Valid {
			w.VoteAverage = voteAvg.Float64
		}
		if imagesJSON.Valid {
			w.ImagesJSON = imagesJSON.String
		}
		w.UpdatedAt = parseSQLiteTime(updatedAt)
		results = append(results, w)
	}
	return results, rows.Err()
}
