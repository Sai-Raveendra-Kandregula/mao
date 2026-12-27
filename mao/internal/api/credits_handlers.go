package api

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"sync"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
	"mao/internal/mediainfo"
)

var (
	creditsScanInFlight sync.Map                    // map[int]struct{} keyed by mediaFileID
	creditsScanSem      = make(chan struct{}, 2)  // cap concurrent ffmpeg tail scans
)

func toAPISkipSegments(dbSegs []db.MediaFileSegment) []SkipSegment {
	out := make([]SkipSegment, 0, len(dbSegs))
	for _, s := range dbSegs {
		var start32, end32 *float32
		if s.StartSeconds != nil {
			v := float32(*s.StartSeconds)
			start32 = &v
		}
		if s.EndSeconds != nil {
			v := float32(*s.EndSeconds)
			end32 = &v
		}
		out = append(out, SkipSegment{
			Type:         SkipSegmentType(s.Type),
			StartSeconds: start32,
			EndSeconds:   end32,
			Source:       s.Source,
		})
	}
	return out
}

func extractCreditsFromSegments(segs []SkipSegment) (*float32, *float32) {
	for _, s := range segs {
		if s.Type == SkipSegmentType("credits") {
			return s.StartSeconds, s.EndSeconds
		}
	}
	return nil, nil
}

func (s *Server) resolveOrScheduleSegments(ctx context.Context, movieID int, mf *db.MediaFile, skipCache bool) ([]SkipSegment, *float32, *float32, string, MediaFileCreditsResponseStatus) {
	if mf == nil {
		return nil, nil, nil, "", MediaFileCreditsResponseStatusUnavailable
	}

	if !skipCache {
		cachedSegs, _ := s.db.GetMediaFileSegments(ctx, mf.ID)
		cachedCredits, _ := s.db.GetMediaFileCredits(ctx, mf.ID)

		if cachedCredits != nil || len(cachedSegs) > 0 {
			apiSegs := toAPISkipSegments(cachedSegs)
			cStart, cEnd := extractCreditsFromSegments(apiSegs)
			source := ""
			if cachedCredits != nil {
				source = cachedCredits.Source
				if cStart == nil && cachedCredits.StartSeconds != nil {
					v := float32(*cachedCredits.StartSeconds)
					cStart = &v
					if cachedCredits.EndSeconds != nil {
						ev := float32(*cachedCredits.EndSeconds)
						cEnd = &ev
					}
					apiSegs = append(apiSegs, SkipSegment{
						Type:         SkipSegmentType("credits"),
						StartSeconds: &v,
						EndSeconds:   cEnd,
						Source:       source,
					})
				}
			} else if len(apiSegs) > 0 {
				source = apiSegs[0].Source
			}
			if len(apiSegs) > 0 {
				return apiSegs, cStart, cEnd, source, MediaFileCreditsResponseStatusReady
			}
			return nil, nil, nil, source, MediaFileCreditsResponseStatusUnavailable
		}
	}

	hasCredits := false
	hasIntro := false

	// Tier 1: embedded chapter markers
	if mf.ChaptersJSON != "" {
		var chapters []mediainfo.Chapter
		if err := json.Unmarshal([]byte(mf.ChaptersJSON), &chapters); err == nil && len(chapters) > 0 {
			if startSec, endSec, ok := mediainfo.DetectIntroFromChapters(chapters, mf.DurationSeconds); ok {
				if err := s.db.SaveMediaFileSegment(ctx, mf.ID, "intro", &startSec, endSec, "chapters"); err != nil {
					log.Printf("warning: failed to save intro segment for media file %d: %v", mf.ID, err)
				}
				hasIntro = true
			}
			if startSec, endSec, ok := mediainfo.DetectCreditsFromChapters(chapters, mf.DurationSeconds); ok {
				if err := s.db.SaveMediaFileSegment(ctx, mf.ID, "credits", &startSec, endSec, "chapters"); err != nil {
					log.Printf("warning: failed to save credits segment for media file %d: %v", mf.ID, err)
				}
				hasCredits = true
			}
		}
	}

	// Tier 2: TheIntroDB community timestamp API (cached in DB on hit)
	if movieID > 0 && (!hasIntro || !hasCredits) {
		if detected, ok := mediainfo.FetchTheIntroDBSegments(ctx, nil, movieID, mf.DurationSeconds, nil, nil); ok {
			for _, seg := range detected {
				if seg.Type == "intro" && hasIntro {
					continue
				}
				if seg.Type == "credits" && hasCredits {
					continue
				}
				if err := s.db.SaveMediaFileSegment(ctx, mf.ID, seg.Type, seg.StartSeconds, seg.EndSeconds, "theintrodb"); err != nil {
					log.Printf("warning: failed to save %s segment for media file %d: %v", seg.Type, mf.ID, err)
				}
				if seg.Type == "credits" {
					hasCredits = true
				}
				if seg.Type == "intro" {
					hasIntro = true
				}
			}
		}
	}

	if hasCredits {
		dbSegs, _ := s.db.GetMediaFileSegments(ctx, mf.ID)
		apiSegs := toAPISkipSegments(dbSegs)
		cStart, cEnd := extractCreditsFromSegments(apiSegs)
		source := "chapters"
		if cc, _ := s.db.GetMediaFileCredits(ctx, mf.ID); cc != nil && cc.Source != "" {
			source = cc.Source
		}
		return apiSegs, cStart, cEnd, source, MediaFileCreditsResponseStatusReady
	}

	// Tier 3: background ffmpeg blackdetect/silencedetect tail scan for credits
	if mf.FilePath != "" && mf.DurationSeconds >= 120 {
		if _, alreadyRunning := creditsScanInFlight.LoadOrStore(mf.ID, struct{}{}); !alreadyRunning {
			mfCopy := *mf
			go func() {
				defer creditsScanInFlight.Delete(mfCopy.ID)
				creditsScanSem <- struct{}{}
				defer func() { <-creditsScanSem }()
				if startSec, endSec, ok := mediainfo.DetectCreditsWithFFmpeg(context.Background(), mfCopy.FilePath, mfCopy.DurationSeconds); ok {
					if err := s.db.SaveMediaFileSegment(context.Background(), mfCopy.ID, "credits", &startSec, endSec, "ffmpeg"); err != nil {
						log.Printf("Warning: failed to save ffmpeg credits segment for media file %d: %v", mfCopy.ID, err)
					}
				} else {
					if err := s.db.SaveMediaFileCredits(context.Background(), mfCopy.ID, nil, nil, "none"); err != nil {
						log.Printf("Warning: failed to save empty credits status for media file %d: %v", mfCopy.ID, err)
					}
				}
			}()
		}
		dbSegs, _ := s.db.GetMediaFileSegments(ctx, mf.ID)
		return toAPISkipSegments(dbSegs), nil, nil, "", MediaFileCreditsResponseStatusPending
	}

	_ = s.db.SaveMediaFileCredits(ctx, mf.ID, nil, nil, "none")
	dbSegs, _ := s.db.GetMediaFileSegments(ctx, mf.ID)
	apiSegs := toAPISkipSegments(dbSegs)
	if len(apiSegs) > 0 {
		return apiSegs, nil, nil, apiSegs[0].Source, MediaFileCreditsResponseStatusReady
	}
	return nil, nil, nil, "none", MediaFileCreditsResponseStatusUnavailable
}

func (s *Server) resolveOrScheduleCredits(ctx context.Context, movieID int, mf *db.MediaFile) (*float32, *float32, string, MediaFileCreditsResponseStatus) {
	_, start, end, source, status := s.resolveOrScheduleSegments(ctx, movieID, mf, false)
	return start, end, source, status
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

	segments, start, end, source, status := s.resolveOrScheduleSegments(c.Request.Context(), movieID, mf, false)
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
		Segments:            &segments,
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

	segType := "credits"
	if req.SegmentType != nil {
		if !req.SegmentType.Valid() {
			c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid segment_type"})
			return
		}
		segType = string(*req.SegmentType)
	}

	if req.CreditsStartSeconds == nil && req.CreditsEndSeconds == nil {
		source := "manual"
		if segType == "credits" {
			source = "none"
		}
		if err := s.db.SaveMediaFileSegment(c.Request.Context(), id, segType, nil, nil, source); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to clear segment timestamps", Details: ptr(err.Error())})
			return
		}
		dbSegs, _ := s.db.GetMediaFileSegments(c.Request.Context(), id)
		apiSegs := toAPISkipSegments(dbSegs)
		cStart, cEnd := extractCreditsFromSegments(apiSegs)
		status := MediaFileCreditsResponseStatusUnavailable
		if len(apiSegs) > 0 {
			status = MediaFileCreditsResponseStatusReady
		}
		src := "none"
		if segType != "credits" && len(apiSegs) > 0 {
			src = apiSegs[0].Source
		}
		c.JSON(http.StatusOK, MediaFileCreditsResponse{
			MediaFileId:         id,
			Status:              status,
			Source:              &src,
			CreditsStartSeconds: cStart,
			CreditsEndSeconds:   cEnd,
			Segments:            &apiSegs,
		})
		return
	}

	var start64 *float64
	if req.CreditsStartSeconds != nil {
		v := float64(*req.CreditsStartSeconds)
		if v < 0 {
			c.JSON(http.StatusBadRequest, ErrorResponse{Error: "credits_start_seconds must be non-negative"})
			return
		}
		start64 = &v
	}
	var end64 *float64
	if req.CreditsEndSeconds != nil {
		v := float64(*req.CreditsEndSeconds)
		if v <= 0 {
			c.JSON(http.StatusBadRequest, ErrorResponse{Error: "credits_end_seconds must be positive"})
			return
		}
		if start64 != nil && v <= *start64 {
			c.JSON(http.StatusBadRequest, ErrorResponse{Error: "credits_end_seconds must be greater than credits_start_seconds"})
			return
		}
		end64 = &v
	}

	if err := s.db.SaveMediaFileSegment(c.Request.Context(), id, segType, start64, end64, "manual"); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to save segment timestamps", Details: ptr(err.Error())})
		return
	}

	dbSegs, _ := s.db.GetMediaFileSegments(c.Request.Context(), id)
	apiSegs := toAPISkipSegments(dbSegs)
	cStart, cEnd := extractCreditsFromSegments(apiSegs)
	src := "manual"
	c.JSON(http.StatusOK, MediaFileCreditsResponse{
		MediaFileId:         id,
		Status:              MediaFileCreditsResponseStatusReady,
		Source:              &src,
		CreditsStartSeconds: cStart,
		CreditsEndSeconds:   cEnd,
		Segments:            &apiSegs,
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

	if err := s.db.ClearMediaFileSegments(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to clear cached segments", Details: ptr(err.Error())})
		return
	}

	movieID := 0
	if mf.MovieID != nil {
		movieID = *mf.MovieID
	}
	segments, start, end, source, status := s.resolveOrScheduleSegments(c.Request.Context(), movieID, mf, true)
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
		Segments:            &segments,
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
