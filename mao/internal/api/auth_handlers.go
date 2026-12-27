package api

import (
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"mao/internal/auth"
	"mao/internal/db"
)

func toUserItem(u *db.User) UserItem {
	var updatedAtStr *string
	if !u.UpdatedAt.IsZero() {
		s := u.UpdatedAt.UTC().Format(time.RFC3339)
		updatedAtStr = &s
	}
	return UserItem{
		Id:        u.ID,
		Username:  u.Username,
		IsAdmin:   u.IsAdmin,
		CreatedAt: u.CreatedAt.UTC().Format(time.RFC3339),
		UpdatedAt: updatedAtStr,
	}
}

func toProfileItem(p *db.Profile) ProfileItem {
	var createdAtStr *string
	if !p.CreatedAt.IsZero() {
		s := p.CreatedAt.UTC().Format(time.RFC3339)
		createdAtStr = &s
	}
	var subPrefs *SubtitlePreferences
	if p.SubtitlePrefs != nil {
		style := SubtitlePreferencesStyle(p.SubtitlePrefs.Style)
		bgTrans := p.SubtitlePrefs.BgTransparency
		langs := p.SubtitlePrefs.PreferredLanguages
		preferSDH := p.SubtitlePrefs.PreferSDH
		subPrefs = &SubtitlePreferences{
			Style:              &style,
			BgTransparency:     &bgTrans,
			PreferredLanguages: &langs,
			PreferSdh:          &preferSDH,
		}
	}
	return ProfileItem{
		Id:                  p.ID,
		Name:                p.Name,
		AvatarColor:         p.AvatarColor,
		AvatarIcon:          p.AvatarIcon,
		AvatarImagePath:     p.AvatarImagePath,
		IsAdmin:             p.IsAdmin,
		HasPin:              p.HasPIN,
		CreatedAt:           createdAtStr,
		SubtitlePreferences: subPrefs,
	}
}

// GetAuthStatus checks if the server has been set up with an admin account.
// (GET /api/auth/status)
func (s *Server) GetAuthStatus(c *gin.Context) {
	isSetup, err := s.db.IsServerSetup(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to check setup status", Details: ptr(err.Error())})
		return
	}

	serverName, _ := s.db.GetConfig(c.Request.Context(), "server_name")
	c.JSON(http.StatusOK, AuthStatusResponse{
		IsSetup:    isSetup,
		ServerName: ptrOrNil(serverName),
	})
}

// SetupServer initializes the server with the initial admin user and default profile.
// (POST /api/auth/setup)
func (s *Server) SetupServer(c *gin.Context) {
	isSetup, err := s.db.IsServerSetup(c.Request.Context())
	if err == nil && isSetup {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Server is already set up"})
		return
	}

	var req SetupServerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	if req.AdminUsername == "" || req.AdminPassword == "" || req.AdminProfileName == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Username, password, and profile name are required"})
		return
	}

	passHash, err := auth.HashPassword(req.AdminPassword)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to process password", Details: ptr(err.Error())})
		return
	}

	var pinHash *string
	if req.AdminPin != nil && *req.AdminPin != "" {
		h, err := auth.HashPIN(*req.AdminPin)
		if err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to process PIN", Details: ptr(err.Error())})
			return
		}
		pinHash = &h
	}

	user, profile, err := s.db.CreateAdminSetup(
		c.Request.Context(),
		req.ServerName,
		req.AdminUsername,
		passHash,
		req.AdminProfileName,
		pinHash,
	)
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Failed to complete setup", Details: ptr(err.Error())})
		return
	}

	token, err := auth.GenerateToken()
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to generate session token", Details: ptr(err.Error())})
		return
	}

	expiresAt := time.Now().Add(90 * 24 * time.Hour)
	err = s.db.CreateSession(c.Request.Context(), token, user.ID, &profile.ID, "Web Client", "web", c.ClientIP(), expiresAt)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to create session", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, AuthLoginResponse{
		Token:     token,
		User:      toUserItem(user),
		ExpiresAt: expiresAt.UTC().Format(time.RFC3339),
	})
}

// Login authenticates a user account with username and password.
// (POST /api/auth/login)
func (s *Server) Login(c *gin.Context) {
	var req LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	user, err := s.db.GetUserByUsername(c.Request.Context(), req.Username)
	if err != nil || !auth.CheckPassword(user.PasswordHash, req.Password) {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Invalid username or password"})
		return
	}

	token, err := auth.GenerateToken()
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to generate session token", Details: ptr(err.Error())})
		return
	}

	deviceName := "Device"
	if req.DeviceName != nil && *req.DeviceName != "" {
		deviceName = *req.DeviceName
	}

	expiresAt := time.Now().Add(90 * 24 * time.Hour)
	err = s.db.CreateSession(c.Request.Context(), token, user.ID, nil, deviceName, "client", c.ClientIP(), expiresAt)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to record session", Details: ptr(err.Error())})
		return
	}

	ua := c.Request.UserAgent()
	ip := c.ClientIP()
	_ = s.db.RecordActivityLog(c.Request.Context(), db.ActivityLogEntry{
		EventType: "logged_in",
		UserID:    &user.ID,
		Username:  &user.Username,
		UserAgent: ptrOrNil(ua),
		IPAddress: ptrOrNil(ip),
		Details:   ptrOrNil(deviceName),
	})

	c.JSON(http.StatusOK, AuthLoginResponse{
		Token:     token,
		User:      toUserItem(user),
		ExpiresAt: expiresAt.UTC().Format(time.RFC3339),
	})
}

// Logout revokes the current session token.
// (POST /api/auth/logout)
func (s *Server) Logout(c *gin.Context) {
	token := extractToken(c)
	if token != "" {
		if err := s.db.DeleteSession(c.Request.Context(), token); err != nil {
			log.Printf("Warning: failed to delete session on logout: %v", err)
		}
	}
	c.JSON(http.StatusOK, SuccessResponse{Success: true})
}

// GetAuthMe returns the current authenticated user account and active profile.
// (GET /api/auth/me)
func (s *Server) GetAuthMe(c *gin.Context) {
	user := GetCurrentUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Unauthorized"})
		return
	}

	var activeProfileItem *ProfileItem
	if p := GetCurrentProfile(c); p != nil {
		pi := toProfileItem(p)
		activeProfileItem = &pi
	}

	c.JSON(http.StatusOK, AuthMeResponse{
		User:          toUserItem(user),
		ActiveProfile: activeProfileItem,
	})
}

// GetUsers returns all user accounts (Admin only).
// (GET /api/users)
func (s *Server) GetUsers(c *gin.Context) {
	users, err := s.db.ListUsers(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to list users", Details: ptr(err.Error())})
		return
	}

	items := make([]UserItem, len(users))
	for i, u := range users {
		items[i] = toUserItem(&u)
	}
	c.JSON(http.StatusOK, items)
}

// CreateUser creates a new user account (Admin only).
// (POST /api/users)
func (s *Server) CreateUser(c *gin.Context) {
	var req CreateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	passHash, err := auth.HashPassword(req.Password)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to process password", Details: ptr(err.Error())})
		return
	}

	user, err := s.db.CreateUser(c.Request.Context(), req.Username, passHash, req.IsAdmin)
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Failed to create user", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, toUserItem(user))
}

// UpdateUser updates user account properties (Admin only).
// (PATCH /api/users/{id})
func (s *Server) UpdateUser(c *gin.Context, id int) {
	var req UpdateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	currentUser := GetCurrentUser(c)
	if currentUser != nil && currentUser.ID == id && req.IsAdmin != nil && !*req.IsAdmin {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "You cannot demote yourself from the administrator role"})
		return
	}

	var passHash *string
	if req.Password != nil && *req.Password != "" {
		h, err := auth.HashPassword(*req.Password)
		if err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to process password", Details: ptr(err.Error())})
			return
		}
		passHash = &h
	}

	err := s.db.UpdateUser(c.Request.Context(), id, passHash, req.IsAdmin)
	if err != nil {
		if errors.Is(err, db.ErrCannotDeleteLastAdmin) {
			c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Cannot remove admin role from the only administrator"})
			return
		}
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to update user", Details: ptr(err.Error())})
		return
	}

	u, err := s.db.GetUserByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to fetch updated user", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, toUserItem(u))
}

// DeleteUser deletes a user account (Admin only).
// (DELETE /api/users/{id})
func (s *Server) DeleteUser(c *gin.Context, id int) {
	currentUser := GetCurrentUser(c)
	if currentUser != nil && currentUser.ID == id {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "You cannot delete your own administrator account"})
		return
	}

	err := s.db.DeleteUser(c.Request.Context(), id)
	if err != nil {
		if errors.Is(err, db.ErrCannotDeleteLastAdmin) {
			c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Cannot delete the last administrator account"})
			return
		}
		if errors.Is(err, db.ErrNotFound) {
			c.JSON(http.StatusNotFound, ErrorResponse{Error: "User not found"})
			return
		}
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to delete user", Details: ptr(err.Error())})
		return
	}
	c.JSON(http.StatusOK, SuccessResponse{Success: true})
}

// GetProfiles lists viewer profiles.
// (GET /api/profiles)
func (s *Server) GetProfiles(c *gin.Context) {
	profiles, err := s.db.ListProfiles(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to list profiles", Details: ptr(err.Error())})
		return
	}

	items := make([]ProfileItem, len(profiles))
	for i, p := range profiles {
		items[i] = toProfileItem(&p)
	}
	c.JSON(http.StatusOK, items)
}

// CreateProfile creates a new viewer profile.
// (POST /api/profiles)
func (s *Server) CreateProfile(c *gin.Context) {
	var req CreateProfileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	var pinHash *string
	if req.Pin != nil && *req.Pin != "" {
		h, err := auth.HashPIN(*req.Pin)
		if err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to process PIN", Details: ptr(err.Error())})
			return
		}
		pinHash = &h
	}

	p, err := s.db.CreateProfile(c.Request.Context(), req.Name, req.AvatarColor, req.AvatarIcon, req.IsAdmin, pinHash)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to create profile", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, toProfileItem(p))
}

// UpdateProfile updates viewer profile properties or PIN.
// (PATCH /api/profiles/{id})
func (s *Server) UpdateProfile(c *gin.Context, id int) {
	var req UpdateProfileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	var pinHash *string
	if req.Pin != nil && *req.Pin != "" {
		h, err := auth.HashPIN(*req.Pin)
		if err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to process PIN", Details: ptr(err.Error())})
			return
		}
		pinHash = &h
	}

	var subPrefs *db.SubtitlePreferences
	if req.SubtitlePreferences != nil {
		sp := &db.SubtitlePreferences{
			Style:          "white_on_black",
			BgTransparency: 20,
		}
		if req.SubtitlePreferences.Style != nil {
			sp.Style = string(*req.SubtitlePreferences.Style)
		}
		if req.SubtitlePreferences.BgTransparency != nil {
			sp.BgTransparency = *req.SubtitlePreferences.BgTransparency
		}
		if req.SubtitlePreferences.PreferredLanguages != nil {
			sp.PreferredLanguages = *req.SubtitlePreferences.PreferredLanguages
		}
		if req.SubtitlePreferences.PreferSdh != nil {
			sp.PreferSDH = *req.SubtitlePreferences.PreferSdh
		}
		subPrefs = sp
	}

	clearPIN := req.ClearPin != nil && *req.ClearPin
	err := s.db.UpdateProfile(
		c.Request.Context(),
		id,
		req.Name,
		req.AvatarColor,
		req.AvatarIcon,
		req.IsAdmin,
		pinHash,
		clearPIN,
		subPrefs,
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to update profile", Details: ptr(err.Error())})
		return
	}

	if pinHash != nil || clearPIN {
		if err := s.db.DeleteProfileSessions(c.Request.Context(), id); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to revoke profile sessions", Details: ptr(err.Error())})
			return
		}
	}

	p, err := s.db.GetProfileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to fetch updated profile", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, toProfileItem(p))
}

// DeleteProfile deletes a viewer profile.
// (DELETE /api/profiles/{id})
func (s *Server) DeleteProfile(c *gin.Context, id int) {
	err := s.db.DeleteProfile(c.Request.Context(), id)
	if err != nil {
		if errors.Is(err, db.ErrNotFound) {
			c.JSON(http.StatusNotFound, ErrorResponse{Error: "Profile not found"})
			return
		}
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to delete profile", Details: ptr(err.Error())})
		return
	}
	c.JSON(http.StatusOK, SuccessResponse{Success: true})
}

// VerifyProfilePIN checks a 4-digit PIN to unlock a profile and update session.
// (POST /api/profiles/{id}/verify-pin)
func (s *Server) VerifyProfilePIN(c *gin.Context, id int) {
	var req VerifyPINRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	p, err := s.db.GetProfileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Profile not found"})
		return
	}

	if p.PINHash == nil || !auth.CheckPIN(*p.PINHash, req.Pin) {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Incorrect PIN"})
		return
	}

	session := GetCurrentSession(c)
	if session != nil {
		if err := s.db.UpdateSessionProfile(c.Request.Context(), session.ID, &id); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to activate profile session", Details: ptr(err.Error())})
			return
		}
	}

	token := extractToken(c)
	c.JSON(http.StatusOK, VerifyPINResponse{
		ProfileToken: token,
		Profile:      toProfileItem(p),
	})
}

// SelectProfile activates a PIN-less profile for the current session.
// (POST /api/profiles/{id}/select)
func (s *Server) SelectProfile(c *gin.Context, id int) {
	p, err := s.db.GetProfileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Profile not found"})
		return
	}

	if p.HasPIN {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Profile is PIN protected; PIN verification required"})
		return
	}

	session := GetCurrentSession(c)
	if session != nil {
		if err := s.db.UpdateSessionProfile(c.Request.Context(), session.ID, &id); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to activate profile session", Details: ptr(err.Error())})
			return
		}
	}

	token := extractToken(c)
	c.JSON(http.StatusOK, VerifyPINResponse{
		ProfileToken: token,
		Profile:      toProfileItem(p),
	})
}

// GetServerConfig returns the current server configuration.
// (GET /api/config)
func (s *Server) GetServerConfig(c *gin.Context) {
	threshold := s.db.GetCompletionThreshold(c.Request.Context())
	cooldownDays := s.db.GetWatchAgainCooldownDays(c.Request.Context())
	showSingle := s.db.GetShowSingleItemCollections(c.Request.Context())
	serverName, _ := s.db.GetConfig(c.Request.Context(), "server_name")

	c.JSON(http.StatusOK, ServerConfigResponse{
		CompletionThresholdPercent: threshold,
		WatchAgainCooldownDays:     cooldownDays,
		ShowSingleItemCollections:  showSingle,
		ServerName:                 ptrOrNil(serverName),
	})
}

// UpdateServerConfig updates server configuration properties (Admin only).
// (PATCH /api/config)
func (s *Server) UpdateServerConfig(c *gin.Context) {
	var req UpdateServerConfigRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	if req.CompletionThresholdPercent != nil {
		val := strconv.Itoa(*req.CompletionThresholdPercent)
		if err := s.db.SetConfig(c.Request.Context(), "completion_threshold_percent", val); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to update threshold", Details: ptr(err.Error())})
			return
		}
	}
	if req.WatchAgainCooldownDays != nil {
		days := *req.WatchAgainCooldownDays
		if days < 0 || days > 365 {
			c.JSON(http.StatusBadRequest, ErrorResponse{Error: "watch_again_cooldown_days must be between 0 and 365"})
			return
		}
		if err := s.db.SetConfig(c.Request.Context(), "watch_again_cooldown_days", strconv.Itoa(days)); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to update watch again cooldown", Details: ptr(err.Error())})
			return
		}
	}
	if req.ShowSingleItemCollections != nil {
		val := "false"
		if *req.ShowSingleItemCollections {
			val = "true"
		}
		if err := s.db.SetConfig(c.Request.Context(), "show_single_item_collections", val); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to update show single item collections", Details: ptr(err.Error())})
			return
		}
	}
	if req.ServerName != nil {
		if err := s.db.SetConfig(c.Request.Context(), "server_name", *req.ServerName); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to update server name", Details: ptr(err.Error())})
			return
		}
	}

	s.GetServerConfig(c)
}

// GetWatchProgress lists in-progress titles for the current active profile.
// (GET /api/user/progress)
func (s *Server) GetWatchProgress(c *gin.Context, params GetWatchProgressParams) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusOK, []WatchProgressItem{})
		return
	}

	limit := 20
	if params.Limit != nil && *params.Limit > 0 {
		limit = *params.Limit
	}

	rows, err := s.db.ListProfileWatchProgress(c.Request.Context(), profile.ID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to fetch watch progress", Details: ptr(err.Error())})
		return
	}

	items := make([]WatchProgressItem, len(rows))
	for i, r := range rows {
		items[i] = WatchProgressItem{
			MovieId:         r.MovieID,
			MediaFileId:     r.MediaFileID,
			AudioTrackId:    r.AudioTrackID,
			SubtitleTrackId: r.SubtitleTrackID,
			PositionSeconds: r.PositionSeconds,
			DurationSeconds: r.DurationSeconds,
			Completed:       r.Completed,
			UpdatedAt:       r.UpdatedAt.UTC().Format(time.RFC3339),
			Title:           ptrOrNil(r.Title),
			PosterPath:      r.PosterPath,
			ReleaseDate:     ptrOrNil(r.ReleaseDate),
		}
	}
	c.JSON(http.StatusOK, items)
}

// GetMovieWatchProgress gets playback progress for a specific movie for the current profile.
// (GET /api/user/progress/{movieId})
func (s *Server) GetMovieWatchProgress(c *gin.Context, movieId int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Watch progress not found"})
		return
	}

	r, err := s.db.GetWatchProgress(c.Request.Context(), profile.ID, movieId)
	if err != nil {
		if err == db.ErrNotFound {
			c.JSON(http.StatusNotFound, ErrorResponse{Error: "Watch progress not found"})
			return
		}
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to fetch watch progress", Details: ptr(err.Error())})
		return
	}

	item := WatchProgressItem{
		MovieId:         r.MovieID,
		MediaFileId:     r.MediaFileID,
		AudioTrackId:    r.AudioTrackID,
		SubtitleTrackId: r.SubtitleTrackID,
		PositionSeconds: r.PositionSeconds,
		DurationSeconds: r.DurationSeconds,
		Completed:       r.Completed,
		UpdatedAt:       r.UpdatedAt.UTC().Format(time.RFC3339),
	}
	c.JSON(http.StatusOK, item)
}

// UpdateWatchProgress records current watch position for the active profile.
// (POST /api/user/progress)
func (s *Server) UpdateWatchProgress(c *gin.Context) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: "Profile selection required to record progress"})
		return
	}

	var req UpdateWatchProgressRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	completed := s.db.IsWatchCompleted(c.Request.Context(), req.MediaFileId, req.PositionSeconds, req.DurationSeconds)

	err := s.db.SaveWatchProgress(
		c.Request.Context(),
		profile.ID,
		req.MovieId,
		req.MediaFileId,
		req.AudioTrackId,
		req.SubtitleTrackId,
		req.PositionSeconds,
		req.DurationSeconds,
		completed,
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to save watch progress", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, WatchProgressItem{
		MovieId:         req.MovieId,
		MediaFileId:     req.MediaFileId,
		AudioTrackId:    req.AudioTrackId,
		SubtitleTrackId: req.SubtitleTrackId,
		PositionSeconds: req.PositionSeconds,
		DurationSeconds: req.DurationSeconds,
		Completed:       completed,
		UpdatedAt:       time.Now().UTC().Format(time.RFC3339),
	})
}
