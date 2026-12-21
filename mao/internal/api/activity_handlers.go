package api

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
)

func (s *Server) resolveMovieTitle(ctx context.Context, movieID int) *string {
	raw, err := s.db.GetMovieRaw(ctx, movieID)
	if err != nil || len(raw) == 0 {
		return nil
	}
	var payload struct {
		Title string `json:"title"`
	}
	if json.Unmarshal(raw, &payload) == nil && payload.Title != "" {
		return &payload.Title
	}
	return nil
}

// GetActivity returns Mao-level title playback stats and user activity logs (Admin only).
func (s *Server) GetActivity(c *gin.Context, params GetActivityParams) {
	eventType := ""
	if params.EventType != nil {
		eventType = string(*params.EventType)
	}
	limit := 100
	if params.Limit != nil {
		limit = *params.Limit
	}
	offset := 0
	if params.Offset != nil {
		offset = *params.Offset
	}

	summary, stats, logs, totalLogs, err := s.db.GetActivityOverview(c.Request.Context(), eventType, limit, offset)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to load activity overview",
			Details: ptr(err.Error()),
		})
		return
	}

	apiStats := make([]TitlePlaybackStat, len(stats))
	for i, st := range stats {
		var lastPlayed *string
		if st.LastPlayedAt != nil {
			sVal := st.LastPlayedAt.UTC().Format(time.RFC3339)
			lastPlayed = &sVal
		}
		apiStats[i] = TitlePlaybackStat{
			MovieId:           st.MovieID,
			Title:             st.Title,
			PosterUrl:         st.PosterURL,
			ReleaseYear:       st.ReleaseYear,
			PlayCount:         st.PlayCount,
			CompletedCount:    st.CompletedCount,
			TotalWatchSeconds: st.TotalWatchSeconds,
			ErrorCount:        st.ErrorCount,
			LastPlayedAt:      lastPlayed,
		}
	}

	apiLogs := make([]ActivityLogItem, len(logs))
	for i, l := range logs {
		apiLogs[i] = ActivityLogItem{
			Id:          l.ID,
			EventType:   ActivityEventType(l.EventType),
			UserId:      l.UserID,
			Username:    l.Username,
			ProfileId:   l.ProfileID,
			ProfileName: l.ProfileName,
			MovieId:     l.MovieID,
			MovieTitle:  l.MovieTitle,
			MediaFileId: l.MediaFileID,
			UserAgent:   l.UserAgent,
			IpAddress:   l.IPAddress,
			Details:     l.Details,
			CreatedAt:   l.CreatedAt.UTC().Format(time.RFC3339),
		}
	}

	c.JSON(http.StatusOK, ActivityOverviewResponse{
		Summary: ActivitySummary{
			TotalPlays:        summary.TotalPlays,
			CompletedPlays:    summary.CompletedPlays,
			TotalWatchSeconds: summary.TotalWatchSeconds,
			UniqueTitles:      summary.UniqueTitles,
			ErrorCount:        summary.ErrorCount,
		},
		TitleStats: apiStats,
		Logs:       apiLogs,
		TotalLogs:  totalLogs,
	})
}

// RecordActivityEvent records a client playback event (started_playing, stopped_playing, playback_error).
func (s *Server) RecordActivityEvent(c *gin.Context) {
	var req RecordActivityEventRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{
			Error:   "Invalid activity event payload",
			Details: ptr(err.Error()),
		})
		return
	}

	var userID *int
	var username *string
	if u := GetCurrentUser(c); u != nil {
		userID = &u.ID
		username = &u.Username
	}
	var profileID *int
	var profileName *string
	if p := GetCurrentProfile(c); p != nil {
		profileID = &p.ID
		profileName = &p.Name
	}

	var movieTitle *string
	if req.MovieId != nil && *req.MovieId > 0 {
		movieTitle = s.resolveMovieTitle(c.Request.Context(), *req.MovieId)
	}

	ua := c.Request.UserAgent()
	ip := c.ClientIP()
	_ = s.db.RecordActivityLog(c.Request.Context(), db.ActivityLogEntry{
		EventType:   string(req.EventType),
		UserID:      userID,
		Username:    username,
		ProfileID:   profileID,
		ProfileName: profileName,
		MovieID:     req.MovieId,
		MovieTitle:  movieTitle,
		MediaFileID: req.MediaFileId,
		UserAgent:   ptrOrNil(ua),
		IPAddress:   ptrOrNil(ip),
		Details:     req.Details,
	})

	c.Status(http.StatusNoContent)
}
