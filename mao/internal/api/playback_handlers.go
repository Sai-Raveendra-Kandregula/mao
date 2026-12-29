package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"mao/internal/db"
	"mao/internal/mediainfo"
	"mao/internal/stream"
)

const resumeLeadInSeconds = 5

func resolveResumeStartSeconds(reqFromStart *bool, reqStartSeconds *float32, savedPos int, savedCompleted bool) float64 {
	if reqFromStart != nil && *reqFromStart {
		return 0
	}
	if reqStartSeconds != nil && *reqStartSeconds >= 0 {
		return float64(*reqStartSeconds)
	}
	if !savedCompleted && savedPos > resumeLeadInSeconds {
		return float64(savedPos - resumeLeadInSeconds)
	}
	return 0
}

func hlsSessionErrorStatus(err error) int {
	if errors.Is(err, stream.ErrSessionTimeout) {
		return http.StatusGatewayTimeout
	}
	return http.StatusInternalServerError
}

func getMediaMimeType(filePath string) string {
	ext := strings.ToLower(filepath.Ext(filePath))
	switch ext {
	case ".mkv":
		return "video/x-matroska"
	case ".mp4", ".m4v":
		return "video/mp4"
	case ".webm":
		return "video/webm"
	case ".mov":
		return "video/quicktime"
	case ".avi":
		return "video/x-msvideo"
	case ".ts":
		return "video/mp2t"
	}
	if t := mime.TypeByExtension(ext); t != "" {
		return t
	}
	return "application/octet-stream"
}

func serveVideoFile(c *gin.Context, filePath string) {
	st, err := os.Stat(filePath)
	if err != nil {
		if os.IsNotExist(err) {
			c.JSON(http.StatusNotFound, ErrorResponse{
				Error:   "Media file not found on disk",
				Details: ptr(filePath),
			})
			return
		}
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to access media file",
			Details: ptr(err.Error()),
		})
		return
	}

	if st.IsDir() {
		c.JSON(http.StatusBadRequest, ErrorResponse{
			Error: "Path is a directory, not a video file",
		})
		return
	}

	mimeType := getMediaMimeType(filePath)
	c.Header("Content-Type", mimeType)
	c.Header("Accept-Ranges", "bytes")

	http.ServeFile(c.Writer, c.Request, filePath)
}

func (s *Server) StreamMovie(c *gin.Context, id int, params StreamMovieParams) {
	mfs, err := s.db.GetMediaFilesForMovie(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Database error retrieving media files",
			Details: ptr(err.Error()),
		})
		return
	}
	if len(mfs) == 0 {
		c.JSON(http.StatusNotFound, ErrorResponse{
			Error: fmt.Sprintf("No media files found for movie ID %d", id),
		})
		return
	}

	primaryFile := mfs[0]
	serveVideoFile(c, primaryFile.FilePath)
}

func (s *Server) StreamMediaFile(c *gin.Context, id int, params StreamMediaFileParams) {
	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Database error retrieving media file",
			Details: ptr(err.Error()),
		})
		return
	}
	if mf == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{
			Error: fmt.Sprintf("Media file %d not found", id),
		})
		return
	}

	serveVideoFile(c, mf.FilePath)
}

func (s *Server) handleMediaHls(c *gin.Context) {
	idStr := c.Param("id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid media file ID"})
		return
	}

	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil || mf == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("Media file %d not found", id)})
		return
	}

	audioTrackID := -1
	if aStr := c.Query("audio"); aStr != "" {
		if parsed, err := strconv.Atoi(aStr); err == nil {
			audioTrackID = parsed
		}
	}

	audioStreamIndex := resolveAudioStreamIndex(mf, audioTrackID)

	var startSeconds float64
	if sStr := c.Query("start"); sStr != "" {
		if parsed, err := strconv.ParseFloat(sStr, 64); err == nil && parsed > 0 {
			startSeconds = parsed
		}
	}

	clientKey := getClientKey(c)
	duration := float64(mf.DurationSeconds)
	if duration == 0 && mf.MovieID != nil {
		if raw, err := s.db.GetMovieRaw(c.Request.Context(), *mf.MovieID); err == nil && raw != nil {
			var m MovieDetails
			if json.Unmarshal(raw, &m) == nil && m.Runtime != nil && *m.Runtime > 0 {
				duration = float64(*m.Runtime * 60)
			}
		}
	}
	var movieID int
	if mf.MovieID != nil {
		movieID = *mf.MovieID
	}
	var profileID int
	currentProfile := GetCurrentProfile(c)
	if currentProfile != nil {
		profileID = currentProfile.ID
	}
	var audioTrackIDPtr *int
	if audioTrackID >= 0 {
		audioTrackIDPtr = &audioTrackID
	}
	var subTrackIDPtr *int
	if sStr := c.Query("sub"); sStr != "" {
		if parsed, err := strconv.Atoi(sStr); err == nil && parsed >= 0 {
			subTrackIDPtr = &parsed
		}
	}

	session, err := s.streamMgr.GetOrCreateSession(clientKey, mf.ID, movieID, profileID, audioTrackIDPtr, subTrackIDPtr, mf.FilePath, audioStreamIndex, startSeconds, duration, mf.VideoCodec, stream.ResolveTranscodePlan(mf.VideoCodec, "", 0, mf.FilePath, nil))
	if err != nil {
		c.JSON(hlsSessionErrorStatus(err), gin.H{"error": fmt.Sprintf("Failed to start HLS session: %v", err)})
		return
	}

	c.Header("Content-Type", "application/vnd.apple.mpegurl")
	c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
	c.Header("Access-Control-Allow-Origin", "*")

	masterM3u8 := fmt.Sprintf("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n#EXT-X-STREAM-INF:BANDWIDTH=20000000\n/api/hls/%s/stream.m3u8\n", session.ID)
	c.String(http.StatusOK, masterM3u8)
}

// CreatePlaybackSession Create or update playback session for a movie
// (POST /api/movies/{id}/playback/session)
func (s *Server) CreatePlaybackSession(c *gin.Context, id int) {
	var req CreatePlaybackSessionRequest
	if c.Request.Body != nil && c.Request.ContentLength > 0 {
		_ = c.ShouldBindJSON(&req)
	}

	mfs, err := s.db.GetMediaFilesForMovie(c.Request.Context(), id)
	if err != nil || len(mfs) == 0 {
		c.JSON(http.StatusNotFound, ErrorResponse{
			Error: fmt.Sprintf("No media files found for movie ID %d", id),
		})
		return
	}

	var profileID int
	currentProfile := GetCurrentProfile(c)
	if currentProfile != nil {
		profileID = currentProfile.ID
	}

	var savedProgress *db.WatchProgressRow
	if profileID > 0 {
		savedProgress, _ = s.db.GetWatchProgress(c.Request.Context(), profileID, id)
	}

	// 1. Resolve Media File
	var activeMF *db.MediaFile
	if req.MediaFileId != nil && *req.MediaFileId > 0 {
		for i := range mfs {
			if mfs[i].ID == *req.MediaFileId {
				activeMF = &mfs[i]
				break
			}
		}
	}
	if activeMF == nil && savedProgress != nil && savedProgress.MediaFileID != nil {
		for i := range mfs {
			if mfs[i].ID == *savedProgress.MediaFileID {
				activeMF = &mfs[i]
				break
			}
		}
	}
	if activeMF == nil {
		activeMF = &mfs[0]
	}

	// 2. Resolve Duration
	duration := float64(activeMF.DurationSeconds)
	if duration == 0 {
		if raw, err := s.db.GetMovieRaw(c.Request.Context(), id); err == nil && raw != nil {
			var m MovieDetails
			if json.Unmarshal(raw, &m) == nil && m.Runtime != nil && *m.Runtime > 0 {
				duration = float64(*m.Runtime * 60)
			}
		}
	}

	sameMediaFile := savedProgress != nil && savedProgress.MediaFileID != nil && *savedProgress.MediaFileID == activeMF.ID

	// 3. Resolve Audio Track
	audioTrackID := -1
	if req.AudioTrackId != nil {
		audioTrackID = *req.AudioTrackId
	} else if sameMediaFile && savedProgress.AudioTrackID != nil {
		audioTrackID = *savedProgress.AudioTrackID
	}
	audioStreamIndex, audioCodec, audioChannels := resolveAudioTrackMeta(activeMF, audioTrackID)
	var audioTrackIDPtr *int
	if audioTrackID >= 0 {
		audioTrackIDPtr = &audioTrackID
	}

	// 4. Resolve Subtitle Track
	var subTrackIDPtr *int
	if req.SubtitleTrackId != nil {
		if *req.SubtitleTrackId > 0 {
			subTrackIDPtr = req.SubtitleTrackId
		}
	} else if sameMediaFile && savedProgress.SubtitleTrackID != nil && (req.FromStart == nil || !*req.FromStart) {
		subTrackIDPtr = savedProgress.SubtitleTrackID
	} else if currentProfile != nil && currentProfile.SubtitlePrefs != nil {
		subTrackIDPtr = selectPreferredSubtitleTrackID(*activeMF, currentProfile.SubtitlePrefs)
	}

	// 5. Resolve Starting Position
	var savedPos int
	var savedCompleted bool
	if savedProgress != nil {
		savedPos = savedProgress.PositionSeconds
		savedCompleted = savedProgress.Completed
	}
	startSeconds := resolveResumeStartSeconds(req.FromStart, req.StartSeconds, savedPos, savedCompleted)

	caps := toStreamCapabilities(req.Capabilities)
	plan := stream.ResolveTranscodePlan(activeMF.VideoCodec, audioCodec, audioChannels, activeMF.FilePath, caps)

	ext := strings.ToLower(filepath.Ext(activeMF.FilePath))
	if ext != ".mkv" && ext != ".mp4" && ext != ".m4v" && plan.VideoCopy && plan.AudioCopy {
		chapters := extractChaptersFromMediaFile(*activeMF)
		segments, _, _, _, _ := s.resolveOrScheduleSegments(c.Request.Context(), id, activeMF, false)
		vTrans := false
		aTrans := false
		copyStr := "copy"
		c.JSON(http.StatusOK, PlaybackSessionResponse{
			StreamId:            fmt.Sprintf("direct_%d_%d", id, activeMF.ID),
			StreamUrl:           fmt.Sprintf("/api/media/%d/stream", activeMF.ID),
			MovieId:             id,
			MediaFileId:         activeMF.ID,
			AudioTrackId:        audioTrackIDPtr,
			SubtitleTrackId:     subTrackIDPtr,
			StartSeconds:        float32(startSeconds),
			DurationSeconds:     float32(duration),
			Chapters:            &chapters,
			VideoTranscoding:    &vTrans,
			AudioTranscoding:    &aTrans,
			TargetVideoCodec:    &copyStr,
			TargetAudioCodec:    &copyStr,
			Segments:            &segments,
		})
		return
	}

	clientKey := getClientKey(c)
	session, err := s.streamMgr.GetOrCreateSession(
		clientKey,
		activeMF.ID,
		id,
		profileID,
		audioTrackIDPtr,
		subTrackIDPtr,
		activeMF.FilePath,
		audioStreamIndex,
		startSeconds,
		duration,
		activeMF.VideoCodec,
		plan,
	)
	if err != nil {
		ua := c.Request.UserAgent()
		ip := c.ClientIP()
		var uid *int
		var uname *string
		if u := GetCurrentUser(c); u != nil {
			uid = &u.ID
			uname = &u.Username
		}
		var pid *int
		var pname *string
		if currentProfile != nil {
			pid = &currentProfile.ID
			pname = &currentProfile.Name
		}
		errMsg := err.Error()
		_ = s.db.RecordActivityLog(c.Request.Context(), db.ActivityLogEntry{
			EventType:   "playback_error",
			UserID:      uid,
			Username:    uname,
			ProfileID:   pid,
			ProfileName: pname,
			MovieID:     &id,
			MovieTitle:  s.resolveMovieTitle(c.Request.Context(), id),
			MediaFileID: &activeMF.ID,
			UserAgent:   ptrOrNil(ua),
			IPAddress:   ptrOrNil(ip),
			Details:     &errMsg,
		})
		c.JSON(hlsSessionErrorStatus(err), ErrorResponse{
			Error: fmt.Sprintf("Failed to start playback session: %v", err),
		})
		return
	}

	chapters := extractChaptersFromMediaFile(*activeMF)
	vTrans := !plan.VideoCopy
	aTrans := !plan.AudioCopy
	targetV := plan.TargetVideoCodec
	targetA := plan.TargetAudioCodec
	var targetACh *int
	if plan.TargetAudioCh > 0 {
		ch := plan.TargetAudioCh
		targetACh = &ch
	}
	actualStart := float32(session.ActualStartSeconds)
	segments, _, _, _, _ := s.resolveOrScheduleSegments(c.Request.Context(), id, activeMF, false)
	resp := PlaybackSessionResponse{
		StreamId:            session.ID,
		StreamUrl:           fmt.Sprintf("/api/hls/%s/master.m3u8", session.ID),
		MovieId:             id,
		MediaFileId:         activeMF.ID,
		AudioTrackId:        audioTrackIDPtr,
		SubtitleTrackId:     subTrackIDPtr,
		StartSeconds:        float32(startSeconds),
		ActualStartSeconds:  &actualStart,
		DurationSeconds:     float32(duration),
		Chapters:            &chapters,
		VideoTranscoding:    &vTrans,
		AudioTranscoding:    &aTrans,
		TargetVideoCodec:    &targetV,
		TargetAudioCodec:    &targetA,
		TargetAudioChannels: targetACh,
		Segments:            &segments,
	}

	c.JSON(http.StatusOK, resp)
}

func (s *Server) handleMovieHls(c *gin.Context) {
	idStr := c.Param("id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid movie ID"})
		return
	}

	mfs, err := s.db.GetMediaFilesForMovie(c.Request.Context(), id)
	if err != nil || len(mfs) == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("No media files found for movie ID %d", id)})
		return
	}

	primary := mfs[0]
	audioTrackID := -1
	if aStr := c.Query("audio"); aStr != "" {
		if parsed, err := strconv.Atoi(aStr); err == nil {
			audioTrackID = parsed
		}
	}

	audioStreamIndex := resolveAudioStreamIndex(&primary, audioTrackID)

	var startSeconds float64
	if sStr := c.Query("start"); sStr != "" {
		if parsed, err := strconv.ParseFloat(sStr, 64); err == nil && parsed > 0 {
			startSeconds = parsed
		}
	}

	clientKey := getClientKey(c)
	duration := float64(primary.DurationSeconds)
	if duration == 0 {
		if raw, err := s.db.GetMovieRaw(c.Request.Context(), id); err == nil && raw != nil {
			var m MovieDetails
			if json.Unmarshal(raw, &m) == nil && m.Runtime != nil && *m.Runtime > 0 {
				duration = float64(*m.Runtime * 60)
			}
		}
	}
	movieID := id
	var profileID int
	currentProfile := GetCurrentProfile(c)
	if currentProfile != nil {
		profileID = currentProfile.ID
	}
	var audioTrackIDPtr *int
	if audioTrackID >= 0 {
		audioTrackIDPtr = &audioTrackID
	}
	var subTrackIDPtr *int
	if sStr := c.Query("sub"); sStr != "" {
		if parsed, err := strconv.Atoi(sStr); err == nil && parsed >= 0 {
			subTrackIDPtr = &parsed
		}
	}

	session, err := s.streamMgr.GetOrCreateSession(clientKey, primary.ID, movieID, profileID, audioTrackIDPtr, subTrackIDPtr, primary.FilePath, audioStreamIndex, startSeconds, duration, primary.VideoCodec, stream.ResolveTranscodePlan(primary.VideoCodec, "", 0, primary.FilePath, nil))
	if err != nil {
		c.JSON(hlsSessionErrorStatus(err), gin.H{"error": fmt.Sprintf("Failed to start HLS session: %v", err)})
		return
	}

	c.Header("Content-Type", "application/vnd.apple.mpegurl")
	c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
	c.Header("Access-Control-Allow-Origin", "*")

	masterM3u8 := fmt.Sprintf("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n#EXT-X-STREAM-INF:BANDWIDTH=20000000\n/api/hls/%s/stream.m3u8\n", session.ID)
	c.String(http.StatusOK, masterM3u8)
}

func (s *Server) handleStopHls(c *gin.Context) {
	sessionID := c.Query("session")
	if sessionID != "" {
		s.streamMgr.StopSession(sessionID)
	} else {
		clientKey := getClientKey(c)
		s.streamMgr.StopClientSession(clientKey)
	}
	c.Status(http.StatusNoContent)
}

func getClientKey(c *gin.Context) string {
	ip := c.ClientIP()
	if ip == "" {
		ip = c.Request.RemoteAddr
		if host, _, err := net.SplitHostPort(ip); err == nil {
			ip = host
		}
	}
	ua := c.Request.UserAgent()
	return fmt.Sprintf("%s|%s", ip, ua)
}

func (s *Server) handleSubtitleVtt(c *gin.Context) {
	idStr := c.Param("id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid media file ID"})
		return
	}

	trackStr := c.Param("track")
	trackStr = strings.TrimSuffix(trackStr, ".vtt")
	trackID, err := strconv.Atoi(trackStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid subtitle track ID"})
		return
	}

	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil || mf == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("Media file %d not found", id)})
		return
	}

	subIndex := resolveSubtitleStreamIndex(mf, trackID)
	if subIndex < 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("Subtitle track %d not found", trackID)})
		return
	}

	var startSeconds float64
	if sStr := c.Query("start"); sStr != "" {
		if parsed, err := strconv.ParseFloat(sStr, 64); err == nil && parsed > 0 {
			startSeconds = parsed
		}
	}

	c.Header("Content-Type", "text/vtt; charset=utf-8")
	if startSeconds > 0 {
		c.Header("Cache-Control", "private, max-age=60")
	} else {
		c.Header("Cache-Control", "public, max-age=86400")
	}
	c.Header("Access-Control-Allow-Origin", "*")

	if err := s.streamMgr.ServeOrExtractSubtitleVTT(c.Request.Context(), mf.ID, mf.FilePath, subIndex, startSeconds, c.Writer); err != nil {
		log.Printf("[VTT] Error extracting subtitle track %d: %v", trackID, err)
	}
}

func isUnsupportedSubtitleFormat(format, codec string) bool {
	combined := strings.ToLower(format + " " + codec)
	return strings.Contains(combined, "pgs") ||
		strings.Contains(combined, "vobsub") ||
		strings.Contains(combined, "dvd_subtitle") ||
		strings.Contains(combined, "dvb_subtitle") ||
		strings.Contains(combined, "dvb subtitle")
}

var langAliases = map[string][]string{
	"en": {"en", "eng", "english"},
	"ja": {"ja", "jpn", "japanese"},
	"es": {"es", "spa", "spanish"},
	"fr": {"fr", "fra", "fre", "french"},
	"de": {"de", "deu", "ger", "german"},
	"hi": {"hi", "hin", "hindi"},
	"ko": {"ko", "kor", "korean"},
	"zh": {"zh", "zho", "chi", "chinese"},
	"ta": {"ta", "tam", "tamil"},
	"ml": {"ml", "mal", "malayalam"},
	"te": {"te", "tel", "telugu"},
	"pt": {"pt", "por", "portuguese"},
	"it": {"it", "ita", "italian"},
	"ar": {"ar", "ara", "arabic"},
	"ru": {"ru", "rus", "russian"},
}

func matchesLanguagePref(trackLang, pref string) bool {
	tl := strings.ToLower(strings.TrimSpace(trackLang))
	pl := strings.ToLower(strings.TrimSpace(pref))
	if tl == "" || pl == "" {
		return false
	}
	if tl == pl || strings.HasPrefix(tl, pl+"-") || strings.HasPrefix(tl, pl+" ") {
		return true
	}
	for _, aliases := range langAliases {
		trackMatch := false
		prefMatch := false
		for _, a := range aliases {
			if tl == a || strings.HasPrefix(tl, a+"-") || strings.HasPrefix(tl, a+" ") {
				trackMatch = true
			}
			if pl == a {
				prefMatch = true
			}
		}
		if trackMatch && prefMatch {
			return true
		}
	}
	return false
}

func selectPreferredSubtitleTrackID(mf db.MediaFile, prefs *db.SubtitlePreferences) *int {
	if prefs == nil || len(prefs.PreferredLanguages) == 0 {
		return nil
	}
	_, _, subTracks := extractTracksFromMediaFile(mf)
	if len(subTracks) == 0 {
		return nil
	}

	for _, prefLang := range prefs.PreferredLanguages {
		var best *SubtitleTrackInfo
		bestScore := -1
		for i := range subTracks {
			t := &subTracks[i]
			if t.IsForced != nil && *t.IsForced {
				continue
			}
			if t.Language == nil || !matchesLanguagePref(*t.Language, prefLang) {
				continue
			}
			isSDH := t.IsSdh != nil && *t.IsSdh
			isDefault := t.IsDefault != nil && *t.IsDefault

			score := 0
			if prefs.PreferSDH == isSDH {
				score += 10
			}
			if isDefault {
				score += 1
			}
			if score > bestScore {
				bestScore = score
				best = t
			}
		}
		if best != nil {
			id := best.Id
			return &id
		}
	}
	return nil
}

func toStreamCapabilities(c *ClientPlaybackCapabilities) *stream.Capabilities {
	if c == nil {
		return nil
	}
	caps := &stream.Capabilities{}
	if c.VideoCodecs != nil {
		caps.VideoCodecs = *c.VideoCodecs
	}
	if c.AudioCodecs != nil {
		caps.AudioCodecs = *c.AudioCodecs
	}
	if c.AudioChannelCodecs != nil {
		caps.AudioChannelCodecs = *c.AudioChannelCodecs
	}
	if c.MaxAudioChannels != nil {
		caps.MaxAudioChannels = *c.MaxAudioChannels
	}
	return caps
}

func resolveAudioStreamIndex(mf *db.MediaFile, audioTrackID int) int {
	idx, _, _ := resolveAudioTrackMeta(mf, audioTrackID)
	return idx
}

func resolveAudioTrackMeta(mf *db.MediaFile, audioTrackID int) (int, string, int) {
	if mf == nil || mf.MediaInfoJSON == "" {
		return 0, "", 0
	}
	var raw mediainfo.RawMediaInfoOutput
	if err := json.Unmarshal([]byte(mf.MediaInfoJSON), &raw); err != nil {
		return 0, "", 0
	}

	audioIdx := 0
	firstCodec := ""
	firstChannels := 0
	for _, track := range raw.Media.Track {
		trackType, _ := track["@type"].(string)
		if trackType == "Audio" {
			codec, _ := track["Format"].(string)
			if codec == "" {
				codec, _ = track["CodecID"].(string)
			}
			channels := parseAudioChannels(track)
			if audioIdx == 0 {
				firstCodec = codec
				firstChannels = channels
			}
			if audioTrackID > 0 {
				if idStr, ok := track["ID"].(string); ok {
					if id, err := strconv.Atoi(idStr); err == nil && id == audioTrackID {
						return audioIdx, codec, channels
					}
				}
				if audioIdx+1 == audioTrackID {
					return audioIdx, codec, channels
				}
			}
			audioIdx++
		}
	}
	return 0, firstCodec, firstChannels
}

func parseAudioChannels(track map[string]interface{}) int {
	for _, key := range []string{"Channels", "Channel(s)"} {
		if v, ok := track[key]; ok {
			switch val := v.(type) {
			case float64:
				if val > 0 {
					return int(val)
				}
			case string:
				if n, err := strconv.Atoi(strings.Fields(val)[0]); err == nil && n > 0 {
					return n
				}
			}
		}
	}
	return 0
}

func resolveSubtitleStreamIndex(mf *db.MediaFile, subtitleTrackID int) int {
	if mf == nil || mf.MediaInfoJSON == "" {
		return -1
	}
	var raw mediainfo.RawMediaInfoOutput
	if err := json.Unmarshal([]byte(mf.MediaInfoJSON), &raw); err != nil {
		return -1
	}

	subIdx := 0
	for _, track := range raw.Media.Track {
		trackType, _ := track["@type"].(string)
		if trackType == "Text" || trackType == "Subtitle" {
			if subtitleTrackID > 0 {
				if idStr, ok := track["ID"].(string); ok {
					if id, err := strconv.Atoi(idStr); err == nil && id == subtitleTrackID {
						return subIdx
					}
				}
				if subIdx+1 == subtitleTrackID {
					return subIdx
				}
			}
			subIdx++
		}
	}
	return -1
}
