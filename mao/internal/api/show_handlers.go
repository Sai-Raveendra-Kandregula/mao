package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"mao/internal/db"
	"mao/internal/stream"
	"mao/internal/tmdb"
)

func (s *Server) SyncShow(ctx context.Context, showID int) error {
	if s.tmdbClient == nil {
		return fmt.Errorf("TMDB client is not configured")
	}
	res, err := s.tmdbClient.FetchShowComplete(ctx, showID)
	if err != nil {
		return err
	}

	posterURL := ""
	if res.Detail.PosterPath != "" && s.mediaStore != nil {
		if u, err := s.mediaStore.SaveImage(ctx, "https://image.tmdb.org/t/p/w780"+res.Detail.PosterPath, fmt.Sprintf("shows/%d/poster.jpg", showID)); err == nil {
			posterURL = u
		}
	}
	widePosterURL := ""
	if res.WidePosterPath != "" && s.mediaStore != nil {
		if u, err := s.mediaStore.SaveImage(ctx, "https://image.tmdb.org/t/p/w1280"+res.WidePosterPath, fmt.Sprintf("shows/%d/poster-wide.jpg", showID)); err == nil {
			widePosterURL = u
		}
	}
	backdropURL := ""
	if res.Detail.BackdropPath != "" && s.mediaStore != nil {
		if u, err := s.mediaStore.SaveImage(ctx, "https://image.tmdb.org/t/p/w1280"+res.Detail.BackdropPath, fmt.Sprintf("shows/%d/backdrop.jpg", showID)); err == nil {
			backdropURL = u
		}
	}
	logoURL := ""
	if res.LogoPath != "" && s.mediaStore != nil {
		if u, err := s.mediaStore.SaveImage(ctx, "https://image.tmdb.org/t/p/w500"+res.LogoPath, fmt.Sprintf("shows/%d/logo.png", showID)); err == nil {
			logoURL = u
		}
	}

	payload := map[string]interface{}{
		"id":                 res.Detail.ID,
		"name":               res.Detail.Name,
		"original_name":      res.Detail.OriginalName,
		"overview":           res.Detail.Overview,
		"first_air_date":     res.Detail.FirstAirDate,
		"status":             res.Detail.Status,
		"vote_average":       res.Detail.VoteAverage,
		"number_of_seasons":  res.Detail.NumberOfSeasons,
		"number_of_episodes": res.Detail.NumberOfEpisodes,
		"poster_path":        res.Detail.PosterPath,
		"backdrop_path":      res.Detail.BackdropPath,
		"genres":             res.Detail.Genres,
		"credits": map[string]interface{}{
			"cast": res.Credits.Cast,
			"crew": res.Credits.Crew,
		},
		"images": map[string]interface{}{
			"poster_url":       posterURL,
			"backdrop_url":     backdropURL,
			"logo_url":         logoURL,
			"wide_poster_path": widePosterURL,
		},
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	if err := s.db.UpsertShow(ctx, showID, raw); err != nil {
		return err
	}

	for _, sec := range res.Detail.Seasons {
		_, _ = s.db.UpsertSeason(ctx, &db.Season{
			ShowID:       showID,
			SeasonNumber: sec.SeasonNumber,
			Name:         sec.Name,
			Overview:     sec.Overview,
			PosterPath:   sec.PosterPath,
			AirDate:      sec.AirDate,
			EpisodeCount: sec.EpisodeCount,
		})
	}
	return nil
}

func (s *Server) SyncShowSeason(ctx context.Context, showID, seasonNumber int) error {
	if existing, _ := s.db.GetShow(ctx, showID); existing == nil {
		if err := s.SyncShow(ctx, showID); err != nil {
			return err
		}
	}
	if s.tmdbClient == nil {
		return fmt.Errorf("TMDB client is not configured")
	}
	seasonData, err := s.tmdbClient.FetchSeason(ctx, showID, seasonNumber)
	if err != nil {
		return err
	}
	rawSeason, _ := json.Marshal(seasonData)
	seasonID, err := s.db.UpsertSeason(ctx, &db.Season{
		ShowID:       showID,
		SeasonNumber: seasonData.SeasonNumber,
		Name:         seasonData.Name,
		Overview:     seasonData.Overview,
		PosterPath:   seasonData.PosterPath,
		AirDate:      seasonData.AirDate,
		EpisodeCount: len(seasonData.Episodes),
		Data:         rawSeason,
	})
	if err != nil {
		return err
	}
	for _, ep := range seasonData.Episodes {
		rawEp, _ := json.Marshal(ep)
		if _, err := s.db.UpsertEpisode(ctx, &db.Episode{
			ShowID:        showID,
			SeasonID:      seasonID,
			SeasonNumber:  ep.SeasonNumber,
			EpisodeNumber: ep.EpisodeNumber,
			Name:          ep.Name,
			Overview:      ep.Overview,
			StillPath:     ep.StillPath,
			AirDate:       ep.AirDate,
			Runtime:       ep.Runtime,
			Data:          rawEp,
		}); err != nil {
			return err
		}
	}
	return nil
}

func parseImagesField(raw string) MovieImages {
	var imgs MovieImages
	if raw != "" {
		_ = json.Unmarshal([]byte(raw), &imgs)
	}
	return imgs
}

func tmdbStillURL(stillPath string) *string {
	if stillPath == "" {
		return nil
	}
	u := "https://image.tmdb.org/t/p/w500" + stillPath
	return &u
}

func toShowNextUp(nu *db.ShowNextUp) *ShowNextUp {
	if nu == nil {
		return nil
	}
	return &ShowNextUp{
		EpisodeId:       nu.Episode.ID,
		SeasonNumber:    nu.Episode.SeasonNumber,
		EpisodeNumber:   nu.Episode.EpisodeNumber,
		EpisodeName:     nu.Episode.Name,
		StillUrl:        tmdbStillURL(nu.Episode.StillPath),
		MediaFileId:     nu.MediaFileID,
		PositionSeconds: nu.PositionSeconds,
		DurationSeconds: nu.DurationSeconds,
	}
}

func (s *Server) GetShows(c *gin.Context) {
	ctx := c.Request.Context()
	rows, err := s.db.ListShows(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to list shows", Details: ptr(err.Error())})
		return
	}
	profile := GetCurrentProfile(c)
	out := make([]ShowSummary, 0, len(rows))
	for _, r := range rows {
		var nextUp *ShowNextUp
		if profile != nil {
			if nu, err := s.db.GetShowNextUpEpisode(ctx, profile.ID, r.ID); err == nil {
				nextUp = toShowNextUp(nu)
			}
		}
		va := float32(r.VoteAverage)
		out = append(out, ShowSummary{
			Id:           r.ID,
			Name:         r.Name,
			Overview:     r.Overview,
			FirstAirDate: r.FirstAirDate,
			VoteAverage:  &va,
			Images:       parseImagesField(r.ImagesJSON),
			NextUp:       nextUp,
		})
	}
	c.JSON(http.StatusOK, out)
}

func (s *Server) buildShowDetails(c *gin.Context, id int) (*ShowDetails, error) {
	ctx := c.Request.Context()
	show, err := s.db.GetShow(ctx, id)
	if err != nil || show == nil {
		return nil, err
	}

	var parsed struct {
		OriginalName     string      `json:"original_name"`
		Status           string      `json:"status"`
		VoteAverage      float32     `json:"vote_average"`
		NumberOfSeasons  int         `json:"number_of_seasons"`
		NumberOfEpisodes int         `json:"number_of_episodes"`
		Images           MovieImages `json:"images"`
		Genres           []struct {
			Name string `json:"name"`
		} `json:"genres"`
		Credits struct {
			Cast []tmdb.RawCastMember `json:"cast"`
			Crew []tmdb.RawCrewMember `json:"crew"`
		} `json:"credits"`
	}
	_ = json.Unmarshal(show.Data, &parsed)

	genres := make([]string, 0, len(parsed.Genres))
	for _, g := range parsed.Genres {
		genres = append(genres, g.Name)
	}

	cast := make([]CastMember, 0, len(parsed.Credits.Cast))
	for _, cm := range parsed.Credits.Cast {
		cast = append(cast, CastMember{
			Id:        cm.ID,
			Name:      cm.Name,
			Character: cm.Character,
		})
	}

	crew := make([]CrewMember, 0, len(parsed.Credits.Crew))
	for _, cw := range parsed.Credits.Crew {
		crew = append(crew, CrewMember{
			Id:   cw.ID,
			Name: cw.Name,
			Job:  cw.Job,
		})
	}

	dbSeasons, _ := s.db.ListSeasonsByShow(ctx, id)
	seasons := make([]SeasonSummary, 0, len(dbSeasons))
	for _, sn := range dbSeasons {
		var poster *string
		if sn.PosterPath != "" {
			u := "https://image.tmdb.org/t/p/w342" + sn.PosterPath
			poster = &u
		}
		seasons = append(seasons, SeasonSummary{
			Id:           sn.ID,
			SeasonNumber: sn.SeasonNumber,
			Name:         sn.Name,
			Overview:     ptr(sn.Overview),
			PosterUrl:    poster,
			AirDate:      ptr(sn.AirDate),
			EpisodeCount: sn.EpisodeCount,
		})
	}

	var nextUp *ShowNextUp
	var inWatchlist *bool
	var reaction *string
	if profile := GetCurrentProfile(c); profile != nil {
		if nu, err := s.db.GetShowNextUpEpisode(ctx, profile.ID, id); err == nil {
			nextUp = toShowNextUp(nu)
		}
		if wl, err := s.db.IsInWatchlist(ctx, profile.ID, db.WatchlistItemTypeShow, id); err == nil {
			inWatchlist = &wl
		}
		if r, err := s.db.GetShowReaction(ctx, profile.ID, id); err == nil && r != "" {
			reaction = &r
		}
	}

	return &ShowDetails{
		Id:               show.ID,
		Name:             show.Name,
		OriginalName:     ptr(parsed.OriginalName),
		Overview:         show.Overview,
		FirstAirDate:     show.FirstAirDate,
		Status:           ptr(parsed.Status),
		VoteAverage:      &parsed.VoteAverage,
		NumberOfSeasons:  &parsed.NumberOfSeasons,
		NumberOfEpisodes: &parsed.NumberOfEpisodes,
		Genres:           genres,
		Images:           parsed.Images,
		Cast:             cast,
		Crew:             crew,
		Seasons:          seasons,
		NextUp:           nextUp,
		InWatchlist:      inWatchlist,
		Reaction:         reaction,
	}, nil
}

func (s *Server) GetShowById(c *gin.Context, id int) {
	detail, err := s.buildShowDetails(c, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load show", Details: ptr(err.Error())})
		return
	}
	if detail == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Show not found"})
		return
	}
	c.JSON(http.StatusOK, detail)
}

func (s *Server) SyncShowById(c *gin.Context, id int) {
	if err := s.SyncShow(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{Error: "Failed to sync show", Details: ptr(err.Error())})
		return
	}
	s.GetShowById(c, id)
}

func (s *Server) DeleteShowById(c *gin.Context, id int) {
	if err := s.db.DeleteShow(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to delete show", Details: ptr(err.Error())})
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) GetShowSeason(c *gin.Context, id int, seasonNumber int) {
	ctx := c.Request.Context()
	seasons, err := s.db.ListSeasonsByShow(ctx, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load seasons", Details: ptr(err.Error())})
		return
	}
	var target *db.Season
	for i := range seasons {
		if seasons[i].SeasonNumber == seasonNumber {
			target = &seasons[i]
			break
		}
	}
	if target == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Season not found"})
		return
	}

	eps, err := s.db.ListEpisodesBySeason(ctx, id, seasonNumber)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load episodes", Details: ptr(err.Error())})
		return
	}
	var progressMap map[int]db.EpisodeWatchProgress
	if profile := GetCurrentProfile(c); profile != nil {
		if pm, err := s.db.ListEpisodeWatchProgressBySeason(ctx, profile.ID, target.ID); err == nil {
			progressMap = pm
		}
	}
	epDetails := make([]EpisodeDetails, 0, len(eps))
	for _, ep := range eps {
		mfs, _ := s.db.GetMediaFilesByEpisode(ctx, ep.ID)
		items := make([]MediaFileItem, 0, len(mfs))
		for _, mf := range mfs {
			items = append(items, toMediaFileItem(mf))
		}
		var wp *WatchProgressItem
		if p, ok := progressMap[ep.ID]; ok {
			wp = &WatchProgressItem{
				MovieId:         ep.ShowID,
				MediaFileId:     p.MediaFileID,
				AudioTrackId:    p.AudioTrackID,
				SubtitleTrackId: p.SubtitleTrackID,
				PositionSeconds: p.PositionSeconds,
				DurationSeconds: p.DurationSeconds,
				Completed:       p.Completed,
				UpdatedAt:       p.UpdatedAt.UTC().Format(time.RFC3339),
			}
		}
		epDetails = append(epDetails, EpisodeDetails{
			Id:            ep.ID,
			ShowId:        ep.ShowID,
			SeasonNumber:  ep.SeasonNumber,
			EpisodeNumber: ep.EpisodeNumber,
			Name:          ep.Name,
			Overview:      ep.Overview,
			StillUrl:      tmdbStillURL(ep.StillPath),
			AirDate:       ptr(ep.AirDate),
			Runtime:       ep.Runtime,
			MediaFiles:    items,
			WatchProgress: wp,
		})
	}

	var poster *string
	if target.PosterPath != "" {
		u := "https://image.tmdb.org/t/p/w342" + target.PosterPath
		poster = &u
	}
	c.JSON(http.StatusOK, SeasonDetails{
		Id:           target.ID,
		ShowId:       target.ShowID,
		SeasonNumber: target.SeasonNumber,
		Name:         target.Name,
		Overview:     ptr(target.Overview),
		PosterUrl:    poster,
		AirDate:      ptr(target.AirDate),
		Episodes:     epDetails,
	})
}

func (s *Server) AddShowToWatchlist(c *gin.Context, id int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile required"})
		return
	}
	if err := s.db.AddToWatchlist(c.Request.Context(), profile.ID, db.WatchlistItemTypeShow, id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to add show to watchlist", Details: ptr(err.Error())})
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) RemoveShowFromWatchlist(c *gin.Context, id int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile required"})
		return
	}
	if err := s.db.RemoveFromWatchlist(c.Request.Context(), profile.ID, db.WatchlistItemTypeShow, id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to remove show from watchlist", Details: ptr(err.Error())})
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) SetShowReaction(c *gin.Context, id int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile required"})
		return
	}
	var req SetMovieReactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid reaction request", Details: ptr(err.Error())})
		return
	}
	if req.Reaction == "" {
		if err := s.db.DeleteShowReaction(c.Request.Context(), profile.ID, id); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to delete show reaction", Details: ptr(err.Error())})
			return
		}
		c.JSON(http.StatusOK, gin.H{"reaction": nil})
		return
	}
	if err := s.db.SetShowReaction(c.Request.Context(), profile.ID, id, string(req.Reaction)); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to set show reaction", Details: ptr(err.Error())})
		return
	}
	c.JSON(http.StatusOK, gin.H{"reaction": req.Reaction})
}

func (s *Server) GetEpisodeById(c *gin.Context, id int) {
	ctx := c.Request.Context()
	ep, err := s.db.GetEpisode(ctx, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load episode", Details: ptr(err.Error())})
		return
	}
	if ep == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Episode not found"})
		return
	}
	mfs, _ := s.db.GetMediaFilesByEpisode(ctx, ep.ID)
	items := make([]MediaFileItem, 0, len(mfs))
	for _, mf := range mfs {
		items = append(items, toMediaFileItem(mf))
	}
	var showName *string
	if show, err := s.db.GetShow(ctx, ep.ShowID); err == nil && show != nil {
		showName = &show.Name
	}
	var wp *WatchProgressItem
	if profile := GetCurrentProfile(c); profile != nil {
		if p, err := s.db.GetEpisodeWatchProgress(ctx, profile.ID, ep.ID); err == nil && p != nil {
			wp = &WatchProgressItem{
				MovieId:         ep.ShowID,
				MediaFileId:     p.MediaFileID,
				AudioTrackId:    p.AudioTrackID,
				SubtitleTrackId: p.SubtitleTrackID,
				PositionSeconds: p.PositionSeconds,
				DurationSeconds: p.DurationSeconds,
				Completed:       p.Completed,
				UpdatedAt:       p.UpdatedAt.UTC().Format(time.RFC3339),
			}
		}
	}
	c.JSON(http.StatusOK, EpisodeDetails{
		Id:            ep.ID,
		ShowId:        ep.ShowID,
		SeasonNumber:  ep.SeasonNumber,
		EpisodeNumber: ep.EpisodeNumber,
		Name:          ep.Name,
		Overview:      ep.Overview,
		StillUrl:      tmdbStillURL(ep.StillPath),
		AirDate:       ptr(ep.AirDate),
		Runtime:       ep.Runtime,
		ShowName:      showName,
		MediaFiles:    items,
		WatchProgress: wp,
	})
}

func (s *Server) UpdateEpisodeWatchProgress(c *gin.Context, episodeId int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile required"})
		return
	}
	var req UpdateWatchProgressRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid progress request", Details: ptr(err.Error())})
		return
	}
	completed := false
	if req.DurationSeconds > 0 {
		completed = float64(req.PositionSeconds)/float64(req.DurationSeconds) >= 0.90
	}
	if err := s.db.UpsertEpisodeWatchProgress(
		c.Request.Context(),
		profile.ID,
		episodeId,
		req.MediaFileId,
		req.AudioTrackId,
		req.SubtitleTrackId,
		req.PositionSeconds,
		req.DurationSeconds,
		completed,
	); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to save episode progress", Details: ptr(err.Error())})
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) StreamEpisode(c *gin.Context, id int, params StreamEpisodeParams) {
	mfs, err := s.db.GetMediaFilesByEpisode(c.Request.Context(), id)
	if err != nil || len(mfs) == 0 {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: fmt.Sprintf("No media files found for episode %d", id)})
		return
	}
	target := mfs[0]
	if params.MediaFileId != nil {
		for _, mf := range mfs {
			if mf.ID == *params.MediaFileId {
				target = mf
				break
			}
		}
	}
	serveVideoFile(c, target.FilePath)
}

func (s *Server) CreateEpisodePlaybackSession(c *gin.Context, id int) {
	var req CreatePlaybackSessionRequest
	if c.Request.Body != nil && c.Request.ContentLength > 0 {
		_ = c.ShouldBindJSON(&req)
	}
	ctx := c.Request.Context()
	ep, err := s.db.GetEpisode(ctx, id)
	if err != nil || ep == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: fmt.Sprintf("Episode %d not found", id)})
		return
	}
	mfs, err := s.db.GetMediaFilesByEpisode(ctx, id)
	if err != nil || len(mfs) == 0 {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: fmt.Sprintf("No media files found for episode %d", id)})
		return
	}
	var savedProg *db.EpisodeWatchProgress
	if profile := GetCurrentProfile(c); profile != nil {
		if p, err := s.db.GetEpisodeWatchProgress(ctx, profile.ID, id); err == nil && p != nil {
			savedProg = p
		}
	}
	activeMF := &mfs[0]
	wantMFID := 0
	if req.MediaFileId != nil && *req.MediaFileId > 0 {
		wantMFID = *req.MediaFileId
	} else if savedProg != nil && savedProg.MediaFileID != nil && *savedProg.MediaFileID > 0 {
		wantMFID = *savedProg.MediaFileID
	}
	if wantMFID > 0 {
		for i := range mfs {
			if mfs[i].ID == wantMFID {
				activeMF = &mfs[i]
				break
			}
		}
	}
	duration := float64(activeMF.DurationSeconds)
	if duration == 0 && ep.Runtime > 0 {
		duration = float64(ep.Runtime * 60)
	}
	var startSeconds float64
	if req.FromStart != nil && *req.FromStart {
		startSeconds = 0
	} else if req.StartSeconds != nil && *req.StartSeconds >= 0 {
		startSeconds = float64(*req.StartSeconds)
	} else if savedProg != nil && !savedProg.Completed && savedProg.PositionSeconds > 0 {
		startSeconds = float64(savedProg.PositionSeconds)
	}
	audioTrackID := -1
	if req.AudioTrackId != nil {
		audioTrackID = *req.AudioTrackId
	} else if savedProg != nil && savedProg.AudioTrackID != nil {
		audioTrackID = *savedProg.AudioTrackID
	}
	subtitleTrackID := req.SubtitleTrackId
	if subtitleTrackID == nil && savedProg != nil && savedProg.SubtitleTrackID != nil {
		subtitleTrackID = savedProg.SubtitleTrackID
	}
	audioStreamIndex, audioCodec, audioChannels := resolveAudioTrackMeta(activeMF, audioTrackID)
	var audioTrackIDPtr *int
	if audioTrackID >= 0 {
		audioTrackIDPtr = &audioTrackID
	}
	segments, creditsStart, creditsEnd, _, _ := s.resolveOrScheduleSegments(ctx, ep.ShowID, activeMF, false)
	caps := toStreamCapabilities(req.Capabilities)
	plan := stream.ResolveTranscodePlan(activeMF.VideoCodec, audioCodec, audioChannels, activeMF.FilePath, caps)

	ext := ""
	if len(activeMF.Extension) > 0 {
		ext = "." + activeMF.Extension
	}
	if ext != ".mkv" && ext != ".mp4" && ext != ".m4v" && plan.VideoCopy && plan.AudioCopy {
		chapters := extractChaptersFromMediaFile(*activeMF)
		vTrans := false
		aTrans := false
		copyStr := "copy"
		c.JSON(http.StatusOK, PlaybackSessionResponse{
			StreamId:            fmt.Sprintf("direct_ep_%d_%d", id, activeMF.ID),
			StreamUrl:           fmt.Sprintf("/api/media/%d/stream", activeMF.ID),
			MovieId:             ep.ShowID,
			MediaFileId:         activeMF.ID,
			AudioTrackId:        audioTrackIDPtr,
			SubtitleTrackId:     subtitleTrackID,
			StartSeconds:        float32(startSeconds),
			DurationSeconds:     float32(duration),
			Chapters:            &chapters,
			Segments:            &segments,
			CreditsStartSeconds: creditsStart,
			CreditsEndSeconds:   creditsEnd,
			VideoTranscoding:    &vTrans,
			AudioTranscoding:    &aTrans,
			TargetVideoCodec:    &copyStr,
			TargetAudioCodec:    &copyStr,
		})
		return
	}

	var profileID int
	if p := GetCurrentProfile(c); p != nil {
		profileID = p.ID
	}
	session, err := s.streamMgr.GetOrCreateSession(
		getClientKey(c),
		activeMF.ID,
		ep.ShowID,
		profileID,
		audioTrackIDPtr,
		subtitleTrackID,
		activeMF.FilePath,
		audioStreamIndex,
		startSeconds,
		duration,
		activeMF.VideoCodec,
		plan,
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: fmt.Sprintf("Failed to start episode playback session: %v", err)})
		return
	}
	chapters := extractChaptersFromMediaFile(*activeMF)
	vTrans := !plan.VideoCopy
	aTrans := !plan.AudioCopy
	targetV := plan.TargetVideoCodec
	targetA := plan.TargetAudioCodec
	c.JSON(http.StatusOK, PlaybackSessionResponse{
		StreamId:            session.ID,
		StreamUrl:           fmt.Sprintf("/api/hls/%s/master.m3u8", session.ID),
		MovieId:             ep.ShowID,
		MediaFileId:         activeMF.ID,
		AudioTrackId:        audioTrackIDPtr,
		SubtitleTrackId:     subtitleTrackID,
		StartSeconds:        float32(startSeconds),
		DurationSeconds:     float32(duration),
		Chapters:            &chapters,
		Segments:            &segments,
		CreditsStartSeconds: creditsStart,
		CreditsEndSeconds:   creditsEnd,
		VideoTranscoding:    &vTrans,
		AudioTranscoding:    &aTrans,
		TargetVideoCodec:    &targetV,
		TargetAudioCodec:    &targetA,
	})
}
