package api

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
	"mao/internal/mediainfo"
)

var creditsScanInFlight sync.Map // map[int]struct{} keyed by mediaFileID

func (s *Server) resolveOrScheduleCredits(ctx context.Context, movieID int, mf *db.MediaFile) (*float32, *float32, string, MediaFileCreditsResponseStatus) {
	if mf == nil {
		return nil, nil, "", MediaFileCreditsResponseStatusUnavailable
	}

	if cached, err := s.db.GetMediaFileCredits(ctx, mf.ID); err == nil && cached != nil {
		if cached.StartSeconds != nil {
			start := float32(*cached.StartSeconds)
			var end *float32
			if cached.EndSeconds != nil {
				v := float32(*cached.EndSeconds)
				end = &v
			}
			return &start, end, cached.Source, MediaFileCreditsResponseStatusReady
		}
		return nil, nil, cached.Source, MediaFileCreditsResponseStatusUnavailable
	}

	// Tier 1: embedded chapter markers
	if mf.ChaptersJSON != "" {
		var chapters []mediainfo.Chapter
		if err := json.Unmarshal([]byte(mf.ChaptersJSON), &chapters); err == nil && len(chapters) > 0 {
			if startSec, endSec, ok := mediainfo.DetectCreditsFromChapters(chapters, mf.DurationSeconds); ok {
				_ = s.db.SaveMediaFileCredits(ctx, mf.ID, &startSec, endSec, "chapters")
				s32 := float32(startSec)
				var e32 *float32
				if endSec != nil {
					v := float32(*endSec)
					e32 = &v
				}
				return &s32, e32, "chapters", MediaFileCreditsResponseStatusReady
			}
		}
	}

	// Tier 2: TheIntroDB community timestamp API (cached in DB on hit)
	if movieID > 0 {
		if startSec, endSec, ok := mediainfo.FetchTheIntroDBCredits(ctx, nil, movieID, mf.DurationSeconds); ok {
			_ = s.db.SaveMediaFileCredits(ctx, mf.ID, &startSec, endSec, "theintrodb")
			s32 := float32(startSec)
			var e32 *float32
			if endSec != nil {
				v := float32(*endSec)
				e32 = &v
			}
			return &s32, e32, "theintrodb", MediaFileCreditsResponseStatusReady
		}
	}

	// Tier 3: background ffmpeg blackdetect/silencedetect tail scan
	if mf.FilePath != "" && mf.DurationSeconds >= 120 {
		if _, alreadyRunning := creditsScanInFlight.LoadOrStore(mf.ID, struct{}{}); !alreadyRunning {
			mfCopy := *mf
			go func() {
				defer creditsScanInFlight.Delete(mfCopy.ID)
				if startSec, endSec, ok := mediainfo.DetectCreditsWithFFmpeg(context.Background(), mfCopy.FilePath, mfCopy.DurationSeconds); ok {
					_ = s.db.SaveMediaFileCredits(context.Background(), mfCopy.ID, &startSec, endSec, "ffmpeg")
				} else {
					_ = s.db.SaveMediaFileCredits(context.Background(), mfCopy.ID, nil, nil, "none")
				}
			}()
		}
		return nil, nil, "", MediaFileCreditsResponseStatusPending
	}

	_ = s.db.SaveMediaFileCredits(ctx, mf.ID, nil, nil, "none")
	return nil, nil, "none", MediaFileCreditsResponseStatusUnavailable
}

func (s *Server) GetMediaFileCredits(c *gin.Context, id int) {
	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load media file", Details: ptr(err.Error())})
		return
	}
	if mf == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Media file not found"})
		return
	}

	movieID := 0
	if mf.MovieID != nil {
		movieID = *mf.MovieID
	}

	start, end, source, status := s.resolveOrScheduleCredits(c.Request.Context(), movieID, mf)
	var srcPtr *string
	if source != "" {
		srcPtr = &source
	}

	c.JSON(http.StatusOK, MediaFileCreditsResponse{
		MediaFileId:         id,
		Status:              status,
		Source:              srcPtr,
		CreditsStartSeconds: start,
		CreditsEndSeconds:   end,
	})
}

func (s *Server) UpdateMediaFileCredits(c *gin.Context, id int) {
	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load media file", Details: ptr(err.Error())})
		return
	}
	if mf == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Media file not found"})
		return
	}

	var req UpdateMediaFileCreditsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	if req.CreditsStartSeconds == nil {
		if err := s.db.SaveMediaFileCredits(c.Request.Context(), id, nil, nil, "none"); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to clear credits timestamps", Details: ptr(err.Error())})
			return
		}
		src := "none"
		c.JSON(http.StatusOK, MediaFileCreditsResponse{
			MediaFileId: id,
			Status:      MediaFileCreditsResponseStatusUnavailable,
			Source:      &src,
		})
		return
	}

	start64 := float64(*req.CreditsStartSeconds)
	if start64 < 0 {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "credits_start_seconds must be non-negative"})
		return
	}
	var end64 *float64
	if req.CreditsEndSeconds != nil {
		v := float64(*req.CreditsEndSeconds)
		if v <= start64 {
			c.JSON(http.StatusBadRequest, ErrorResponse{Error: "credits_end_seconds must be greater than credits_start_seconds"})
			return
		}
		end64 = &v
	}

	if err := s.db.SaveMediaFileCredits(c.Request.Context(), id, &start64, end64, "manual"); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to save credits timestamps", Details: ptr(err.Error())})
		return
	}

	src := "manual"
	c.JSON(http.StatusOK, MediaFileCreditsResponse{
		MediaFileId:         id,
		Status:              MediaFileCreditsResponseStatusReady,
		Source:              &src,
		CreditsStartSeconds: req.CreditsStartSeconds,
		CreditsEndSeconds:   req.CreditsEndSeconds,
	})
}

func (s *Server) RedetectMediaFileCredits(c *gin.Context, id int) {
	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load media file", Details: ptr(err.Error())})
		return
	}
	if mf == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Media file not found"})
		return
	}

	if err := s.db.ClearMediaFileCredits(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to clear cached credits", Details: ptr(err.Error())})
		return
	}

	movieID := 0
	if mf.MovieID != nil {
		movieID = *mf.MovieID
	}
	start, end, source, status := s.resolveOrScheduleCredits(c.Request.Context(), movieID, mf)
	var srcPtr *string
	if source != "" {
		srcPtr = &source
	}

	c.JSON(http.StatusOK, MediaFileCreditsResponse{
		MediaFileId:         id,
		Status:              status,
		Source:              srcPtr,
		CreditsStartSeconds: start,
		CreditsEndSeconds:   end,
	})
}

func (s *Server) attachMediaFileLabels(ctx context.Context, items []MediaFileItem) {
	if len(items) == 0 {
		return
	}
	ids := make([]int, len(items))
	for i, it := range items {
		ids[i] = it.Id
	}
	labels, err := s.db.GetMediaFileVersionLabels(ctx, ids)
	if err != nil || len(labels) == 0 {
		return
	}
	for i := range items {
		if lbl, ok := labels[items[i].Id]; ok && lbl != "" {
			items[i].Label = ptr(lbl)
		}
	}
}

func (s *Server) UpdateMediaFileLabel(c *gin.Context, id int) {
	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load media file", Details: ptr(err.Error())})
		return
	}
	if mf == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Media file not found"})
		return
	}

	var req UpdateMediaFileLabelRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid request payload", Details: ptr(err.Error())})
		return
	}

	if err := s.db.UpdateMediaFileVersionLabel(c.Request.Context(), id, req.Label); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to save media file label", Details: ptr(err.Error())})
		return
	}

	labels, _ := s.db.GetMediaFileVersionLabels(c.Request.Context(), []int{id})
	var labelPtr *string
	if lbl, ok := labels[id]; ok && lbl != "" {
		labelPtr = &lbl
	}

	c.JSON(http.StatusOK, MediaFileLabelResponse{
		MediaFileId: id,
		Label:       labelPtr,
	})
}
