package api

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
)

const (
	ContextKeyUser    = "mao_user"
	ContextKeyProfile = "mao_profile"
	ContextKeySession = "mao_session"
)

// extractToken extracts the bearer token from the Authorization header or ?token query param.
func extractToken(c *gin.Context) string {
	authHeader := c.GetHeader("Authorization")
	if strings.HasPrefix(authHeader, "Bearer ") {
		return strings.TrimPrefix(authHeader, "Bearer ")
	}
	if qToken := c.Query("token"); qToken != "" {
		return qToken
	}
	return ""
}

// GetCurrentUser retrieves the authenticated user from the Gin context.
func GetCurrentUser(c *gin.Context) *db.User {
	if val, ok := c.Get(ContextKeyUser); ok {
		if u, ok := val.(*db.User); ok {
			return u
		}
	}
	return nil
}

// GetCurrentProfile retrieves the active profile from the Gin context.
func GetCurrentProfile(c *gin.Context) *db.Profile {
	if val, ok := c.Get(ContextKeyProfile); ok {
		if p, ok := val.(*db.Profile); ok {
			return p
		}
	}
	return nil
}

// GetCurrentSession retrieves the active session from the Gin context.
func GetCurrentSession(c *gin.Context) *db.Session {
	if val, ok := c.Get(ContextKeySession); ok {
		if s, ok := val.(*db.Session); ok {
			return s
		}
	}
	return nil
}

// RequireUser ensures the request comes from an authenticated user account.
func (s *Server) RequireUser() gin.HandlerFunc {
	return func(c *gin.Context) {
		token := extractToken(c)
		if token == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, ErrorResponse{
				Error: "Unauthorized: authentication token required",
			})
			return
		}

		session, user, profile, err := s.db.GetSession(c.Request.Context(), token)
		if err != nil || user == nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, ErrorResponse{
				Error: "Unauthorized: invalid or expired session",
			})
			return
		}

		c.Set(ContextKeySession, session)
		c.Set(ContextKeyUser, user)
		if profile != nil {
			c.Set(ContextKeyProfile, profile)
		}
		c.Next()
	}
}

// RequireAdmin ensures the authenticated user is an administrator.
func (s *Server) RequireAdmin() gin.HandlerFunc {
	return func(c *gin.Context) {
		user := GetCurrentUser(c)
		if user == nil || !user.IsAdmin {
			c.AbortWithStatusJSON(http.StatusForbidden, ErrorResponse{
				Error: "Forbidden: administrator privileges required",
			})
			return
		}
		c.Next()
	}
}

// RequireProfile ensures an active viewer profile is selected for the session.
func (s *Server) RequireProfile() gin.HandlerFunc {
	return func(c *gin.Context) {
		profile := GetCurrentProfile(c)
		if profile == nil {
			c.AbortWithStatusJSON(http.StatusForbidden, ErrorResponse{
				Error: "Forbidden: active viewer profile required",
			})
			return
		}
		c.Next()
	}
}

// AuthMiddleware applies authentication and authorization checks across API routes.
func (s *Server) AuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		path := c.Request.URL.Path

		// 1. Static, SPA, and low-latency HLS file endpoints are open
		if !strings.HasPrefix(path, "/api") || strings.HasPrefix(path, "/api/hls") {
			c.Next()
			return
		}

		// 2. Public authentication endpoints
		if path == "/api/auth/status" || path == "/api/auth/setup" || path == "/api/auth/login" {
			c.Next()
			return
		}

		// 3. Media streaming & subtitle endpoints allow direct playback or token via query
		if strings.HasSuffix(path, "/stream") || strings.Contains(path, "/hls/") || strings.Contains(path, "/subtitles/") {
			token := extractToken(c)
			if token != "" {
				if session, user, profile, err := s.db.GetSession(c.Request.Context(), token); err == nil && user != nil {
					c.Set(ContextKeySession, session)
					c.Set(ContextKeyUser, user)
					if profile != nil {
						c.Set(ContextKeyProfile, profile)
					}
				}
			}
			c.Next()
			return
		}

		// 4. Token validation for all protected routes
		token := extractToken(c)
		if token == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, ErrorResponse{
				Error: "Unauthorized: authentication token required",
			})
			return
		}

		session, user, profile, err := s.db.GetSession(c.Request.Context(), token)
		if err != nil || user == nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, ErrorResponse{
				Error: "Unauthorized: invalid or expired session",
			})
			return
		}

		c.Set(ContextKeySession, session)
		c.Set(ContextKeyUser, user)
		if profile != nil {
			c.Set(ContextKeyProfile, profile)
		}

		// 5. Admin-only endpoints check
		isAdminRoute := strings.HasPrefix(path, "/api/users") ||
			strings.HasPrefix(path, "/api/libraries") ||
			(path == "/api/activity" && c.Request.Method == http.MethodGet) ||
			path == "/api/media/unmatched" ||
			(strings.HasPrefix(path, "/api/media/") && strings.HasSuffix(path, "/match")) ||
			(strings.HasPrefix(path, "/api/movies/") && strings.HasSuffix(path, "/sync")) ||
			(path == "/api/config" && c.Request.Method == http.MethodPatch)

		if isAdminRoute && !user.IsAdmin {
			c.AbortWithStatusJSON(http.StatusForbidden, ErrorResponse{
				Error: "Forbidden: administrator privileges required",
			})
			return
		}

		// 6. Profile-required endpoints
		isProfileRoute := path == "/api/user/progress"
		if isProfileRoute && profile == nil {
			c.AbortWithStatusJSON(http.StatusForbidden, ErrorResponse{
				Error: "Forbidden: active viewer profile required",
			})
			return
		}

		c.Next()
	}
}
