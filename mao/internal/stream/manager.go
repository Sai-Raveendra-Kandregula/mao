package stream

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// Session represents an active FFmpeg HLS remuxing session.
type Session struct {
	ID              string
	ClientKey       string
	MediaFileID     int
	MovieID         int
	ProfileID       int
	AudioTrackID    *int
	SubtitleTrackID *int
	FilePath        string
	AudioIndex         int
	StartSeconds       float64
	ActualStartSeconds float64
	DurationSeconds    float64
	VideoCodec      string
	Plan            TranscodePlan
	Dir             string
	Cmd             *exec.Cmd
	Cancel          context.CancelFunc
	CreatedAt       time.Time
	LastAccess      time.Time
	LastProgress    time.Time
	Ready           chan struct{}
	probeDone       chan struct{}
	Err             error
	mu              sync.Mutex
	done            bool
}

type ProgressCallback func(ctx context.Context, profileID, movieID, mediaFileID int, audioTrackID, subTrackID *int, positionSeconds, durationSeconds int)

// DefaultReadyTimeout is how long GetOrCreateSession waits for FFmpeg to
// emit the initial playlist and first media segment before aborting.
const DefaultReadyTimeout = 30 * time.Second

// ErrSessionTimeout is returned when FFmpeg does not produce initial HLS
// segments within the session startup timeout.
var ErrSessionTimeout = errors.New("timed out waiting for HLS stream generation")

// Manager manages active HLS streaming sessions and subtitle extractions.
type Manager struct {
	sessions     map[string]*Session
	mu           sync.Mutex
	baseDir      string
	vttDir       string
	vttMu        sync.Mutex
	vttLocks     map[string]*sync.Mutex
	vttInflight  map[string]bool
	progressCb   ProgressCallback
	readyTimeout time.Duration
}

func (m *Manager) SetProgressCallback(cb ProgressCallback) {
	m.mu.Lock()
	m.progressCb = cb
	m.mu.Unlock()
}

// NewManager creates a new stream manager and starts the background cleanup task.
func NewManager() *Manager {
	baseDir := filepath.Join(os.TempDir(), "mao-hls")
	vttDir := filepath.Join(baseDir, "vtt")
	_ = os.MkdirAll(baseDir, 0755)
	_ = os.MkdirAll(vttDir, 0755)

	m := &Manager{
		sessions:     make(map[string]*Session),
		baseDir:      baseDir,
		vttDir:       vttDir,
		vttLocks:     make(map[string]*sync.Mutex),
		vttInflight:  make(map[string]bool),
		readyTimeout: DefaultReadyTimeout,
	}

	go m.cleanupLoop()
	return m
}

func hashKey(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:6])
}

// GetOrCreateSession gets or creates an HLS remuxing session for the given client, media file, and audio track.
// Enforces a single active session policy per Client (IP + User-Agent).
func (m *Manager) GetOrCreateSession(
	clientKey string,
	mediaFileID int,
	movieID int,
	profileID int,
	audioTrackID *int,
	subTrackID *int,
	filePath string,
	audioIndex int,
	startSeconds float64,
	durationSeconds float64,
	videoCodec string,
	plan TranscodePlan,
) (*Session, error) {
	clientHash := hashKey(clientKey)
	sessionID := fmt.Sprintf("c%s_m%d_a%d_%s_s%d", clientHash, mediaFileID, audioIndex, plan.ProfileKey(), int(startSeconds))

	m.mu.Lock()
	if s, exists := m.sessions[sessionID]; exists {
		s.mu.Lock()
		err := s.Err
		s.LastAccess = time.Now()
		s.SubtitleTrackID = subTrackID
		s.mu.Unlock()
		if err == nil {
			m.mu.Unlock()
			select {
			case <-s.Ready:
				if s.Err != nil {
					return nil, s.Err
				}
				if s.probeDone != nil {
					select {
					case <-s.probeDone:
					case <-time.After(10 * time.Second):
					}
				}
				return s, nil
			case <-time.After(5 * time.Second):
				return s, nil
			}
		}
	}

	// Single session policy: cancel any existing session for this clientKey
	for id, s := range m.sessions {
		if s.ClientKey == clientKey && id != sessionID {
			s.Cancel()
			_ = os.RemoveAll(s.Dir)
			delete(m.sessions, id)
			log.Printf("[HLS] Canceled previous session %s for client [%s] on new stream request", id, clientKey)
		}
	}

	sessionDir := filepath.Join(m.baseDir, sessionID)
	_ = os.RemoveAll(sessionDir)
	if err := os.MkdirAll(sessionDir, 0755); err != nil {
		m.mu.Unlock()
		return nil, fmt.Errorf("failed to create session directory: %w", err)
	}

	ctx, cancel := context.WithCancel(context.Background())

	probeDone := make(chan struct{})
	session := &Session{
		ID:                 sessionID,
		ClientKey:          clientKey,
		MediaFileID:        mediaFileID,
		MovieID:            movieID,
		ProfileID:          profileID,
		AudioTrackID:       audioTrackID,
		SubtitleTrackID:    subTrackID,
		FilePath:           filePath,
		AudioIndex:         audioIndex,
		StartSeconds:       startSeconds,
		ActualStartSeconds: startSeconds,
		DurationSeconds:    durationSeconds,
		VideoCodec:         videoCodec,
		Plan:               plan,
		Dir:                sessionDir,
		Cancel:             cancel,
		CreatedAt:          time.Now(),
		LastAccess:         time.Now(),
		LastProgress:       time.Now(),
		Ready:              make(chan struct{}),
		probeDone:          probeDone,
	}
	m.sessions[sessionID] = session
	m.mu.Unlock()

	// Probe exact keyframe PTS concurrently with FFmpeg startup so it adds zero latency
	if startSeconds > 0 {
		go func() {
			defer close(probeDone)
			probeCtx, probeCancel := context.WithTimeout(ctx, 10*time.Second)
			defer probeCancel()
			actual := probeActualStartSeconds(probeCtx, filePath, startSeconds)
			session.mu.Lock()
			session.ActualStartSeconds = actual
			session.mu.Unlock()
		}()
	} else {
		close(probeDone)
	}

	// Launch FFmpeg
	go m.startFfmpeg(ctx, session)

	// Wait for initial HLS artifacts to be generated
	readyTimeout := m.readyTimeout
	if readyTimeout <= 0 {
		readyTimeout = DefaultReadyTimeout
	}
	select {
	case <-session.Ready:
		if session.Err != nil {
			return nil, session.Err
		}
		<-probeDone
		return session, nil
	case <-time.After(readyTimeout):
		// Check if initial segment exists despite timeout
		fmp4 := plan.UseFMP4 || isMKV(filePath)
		m3u8OK := fileExists(filepath.Join(sessionDir, "stream.m3u8"))
		readyOK := m3u8OK && fileExists(filepath.Join(sessionDir, "segment_0000.ts"))
		if fmp4 {
			readyOK = m3u8OK && fileExists(filepath.Join(sessionDir, "init.mp4")) && fileExists(filepath.Join(sessionDir, "segment_0000.m4s"))
		}
		if readyOK {
			<-probeDone
			return session, nil
		}
		cancel()
		m.mu.Lock()
		if cur, ok := m.sessions[sessionID]; ok && cur == session {
			delete(m.sessions, sessionID)
		}
		m.mu.Unlock()
		_ = os.RemoveAll(sessionDir)
		return nil, ErrSessionTimeout
	}
}

// StopClientSession terminates and cleans up any active HLS session for the given clientKey,
// skipping any session created in the last 3 seconds to avoid race conditions with rapid mounting/re-mounting.
func (m *Manager) StopClientSession(clientKey string) {
	if clientKey == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	now := time.Now()
	for id, s := range m.sessions {
		if s.ClientKey == clientKey {
			if now.Sub(s.CreatedAt) < 3*time.Second {
				log.Printf("[HLS] Skipping StopClientSession for recently created session %s (%v old)", id, now.Sub(s.CreatedAt))
				continue
			}
			s.Cancel()
			_ = os.RemoveAll(s.Dir)
			delete(m.sessions, id)
			log.Printf("[HLS] Stopped session %s for client [%s]", id, clientKey)
		}
	}
}

// StopSession terminates and cleans up a specific active HLS session by ID.
func (m *Manager) StopSession(sessionID string) {
	if sessionID == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	if s, exists := m.sessions[sessionID]; exists {
		if time.Since(s.CreatedAt) < 3*time.Second {
			log.Printf("[HLS] Skipping StopSession for recently created session %s (%v old)", sessionID, time.Since(s.CreatedAt))
			return
		}
		s.Cancel()
		_ = os.RemoveAll(s.Dir)
		delete(m.sessions, sessionID)
		log.Printf("[HLS] Stopped session %s explicitly", sessionID)
	}
}

func isMKV(filePath string) bool {
	return strings.EqualFold(filepath.Ext(filePath), ".mkv")
}

func buildFfmpegArgs(s *Session) []string {
	args := []string{
		"-hide_banner",
		"-loglevel", "warning",
	}

	if s.StartSeconds > 0 {
		args = append(args, "-noaccurate_seek", "-ss", fmt.Sprintf("%.3f", s.StartSeconds))
	}

	args = append(args,
		"-i", s.FilePath,
		"-map", "0:v:0",
	)
	if len(s.Plan.VideoArgs) > 0 {
		args = append(args, s.Plan.VideoArgs...)
	} else {
		args = append(args, "-c:v", "copy")
		if strings.Contains(strings.ToLower(s.VideoCodec), "hevc") || strings.Contains(strings.ToLower(s.VideoCodec), "h265") {
			args = append(args, "-tag:v", "hvc1")
		}
	}

	if s.AudioIndex >= 0 {
		args = append(args, "-map", fmt.Sprintf("0:a:%d", s.AudioIndex))
		if len(s.Plan.AudioArgs) > 0 {
			if !s.Plan.AudioCopy {
				args = append(args, "-af", "aresample=async=1")
			}
			args = append(args, s.Plan.AudioArgs...)
		} else {
			args = append(args, "-c:a", "copy")
		}
	}

	args = append(args,
		"-strict", "unofficial",
		"-copyts",
		"-avoid_negative_ts", "make_zero",
		"-muxdelay", "0",
		"-f", "hls",
		"-hls_init_time", "2",
		"-hls_time", "4",
		"-hls_playlist_type", "event",
		"-hls_list_size", "0",
		"-hls_flags", "append_list+temp_file+independent_segments",
	)

	if s.Plan.UseFMP4 || isMKV(s.FilePath) {
		args = append(args,
			"-hls_segment_type", "fmp4",
			"-hls_fmp4_init_filename", "init.mp4",
			"-hls_segment_filename", filepath.Join(s.Dir, "segment_%04d.m4s"),
		)
	} else {
		args = append(args,
			"-hls_segment_filename", filepath.Join(s.Dir, "segment_%04d.ts"),
		)
	}

	args = append(args, filepath.Join(s.Dir, "stream.m3u8"))
	return args
}

func (m *Manager) startFfmpeg(ctx context.Context, s *Session) {
	args := buildFfmpegArgs(s)

	cmd := exec.CommandContext(ctx, "ffmpeg", args...)
	s.Cmd = cmd

	// Capture stderr for debugging if needed
	var stderr strings.Builder
	cmd.Stderr = &stderr

	if err := cmd.Start(); err != nil {
		s.mu.Lock()
		s.Err = fmt.Errorf("ffmpeg start failed: %w", err)
		s.done = true
		s.mu.Unlock()
		close(s.Ready)
		return
	}

	// Poll for stream.m3u8 and initial segment (plus init.mp4 for fmp4) before marking ready
	go func() {
		fmp4 := s.Plan.UseFMP4 || isMKV(s.FilePath)
		initPath := filepath.Join(s.Dir, "init.mp4")
		m3u8Path := filepath.Join(s.Dir, "stream.m3u8")
		seg0Path := filepath.Join(s.Dir, "segment_0000.ts")
		if fmp4 {
			seg0Path = filepath.Join(s.Dir, "segment_0000.m4s")
		}

		for {
			ready := fileExists(m3u8Path) && fileExists(seg0Path) && (!fmp4 || fileExists(initPath))
			if ready {
				fi2, err2 := os.Stat(m3u8Path)
				fi3, err3 := os.Stat(seg0Path)
				initOK := true
				if fmp4 {
					fi1, err1 := os.Stat(initPath)
					initOK = err1 == nil && fi1.Size() > 0
				}
				if initOK && err2 == nil && fi2.Size() > 0 && err3 == nil && fi3.Size() > 0 {
					select {
					case <-s.Ready:
					default:
						close(s.Ready)
					}
					return
				}
			}
			select {
			case <-ctx.Done():
				return
			case <-s.Ready:
				return
			case <-time.After(100 * time.Millisecond):
			}
		}
	}()

	err := cmd.Wait()

	s.mu.Lock()
	s.done = true
	if err != nil && ctx.Err() == nil {
		s.Err = fmt.Errorf("ffmpeg exited with error: %w (stderr: %s)", err, stderr.String())
		log.Printf("[HLS] Session %s error: %v", s.ID, s.Err)
	}
	s.mu.Unlock()

	select {
	case <-s.Ready:
	default:
		close(s.Ready)
	}
}

func (s *Session) calculateSegmentPosition(segIndex int) int {
	content, err := os.ReadFile(filepath.Join(s.Dir, "stream.m3u8"))
	if err != nil {
		return int(s.StartSeconds) + segIndex*4
	}
	lines := strings.Split(string(content), "\n")
	var total float64
	var currDur float64
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "#EXTINF:") {
			parts := strings.Split(strings.TrimPrefix(line, "#EXTINF:"), ",")
			if len(parts) > 0 {
				if d, err := strconv.ParseFloat(parts[0], 64); err == nil {
					currDur = d
				}
			}
		} else if strings.HasSuffix(line, ".m4s") {
			var idx int
			if n, _ := fmt.Sscanf(line, "segment_%04d.m4s", &idx); n == 1 {
				if idx == segIndex {
					return int(s.StartSeconds + total)
				}
			}
			total += currDur
		}
	}
	return int(s.StartSeconds + total)
}

// ServeSessionFile serves a stream playlist, init segment, or media segment file.
func (m *Manager) ServeSessionFile(c *gin.Context, sessionID, fileName string) {
	m.mu.Lock()
	session, exists := m.sessions[sessionID]
	m.mu.Unlock()

	if !exists {
		c.JSON(http.StatusNotFound, gin.H{"error": "HLS streaming session not found or expired"})
		return
	}

	session.mu.Lock()
	session.LastAccess = time.Now()
	session.mu.Unlock()

	cleanName := filepath.Base(fileName)
	targetPath := filepath.Join(session.Dir, cleanName)

	if cleanName == "master.m3u8" {
		c.Header("Content-Type", "application/vnd.apple.mpegurl")
		c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
		c.Header("Access-Control-Allow-Origin", "*")
		token := c.Query("token")
		tokenQuery := ""
		if token != "" {
			tokenQuery = "?token=" + url.QueryEscape(token)
		}
		masterM3u8 := fmt.Sprintf("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n#EXT-X-STREAM-INF:BANDWIDTH=20000000\n/api/hls/%s/stream.m3u8%s\n", session.ID, tokenQuery)
		c.String(http.StatusOK, masterM3u8)
		return
	}

	if m.progressCb != nil && session.ProfileID > 0 && session.MovieID > 0 {
		var segIndex int
		if n, _ := fmt.Sscanf(cleanName, "segment_%04d.m4s", &segIndex); n == 1 {
			now := time.Now()
			session.mu.Lock()
			shouldUpdate := now.Sub(session.LastProgress) >= 8*time.Second
			if shouldUpdate {
				session.LastProgress = now
			}
			session.mu.Unlock()

			if shouldUpdate {
				pos := session.calculateSegmentPosition(segIndex)
				dur := int(session.DurationSeconds)
				profID := session.ProfileID
				movID := session.MovieID
				mfID := session.MediaFileID
				aID := session.AudioTrackID
				sID := session.SubtitleTrackID
				go m.progressCb(context.Background(), profID, movID, mfID, aID, sID, pos, dur)
			}
		}
	}

	if strings.HasSuffix(cleanName, ".m3u8") {
		c.Header("Content-Type", "application/vnd.apple.mpegurl")
		c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
		c.Header("Access-Control-Allow-Origin", "*")

		if !fileExists(targetPath) {
			for i := 0; i < 100; i++ {
				session.mu.Lock()
				isRunning := !session.done
				session.mu.Unlock()
				if !isRunning {
					break
				}
				select {
				case <-c.Request.Context().Done():
					return
				case <-time.After(100 * time.Millisecond):
				}
				if fileExists(targetPath) {
					break
				}
			}
		}

		content, err := os.ReadFile(targetPath)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read playlist"})
			return
		}
		manifest := string(content)
		manifest = strings.ReplaceAll(manifest, "TIME_OFFSET", "TIME-OFFSET")

		if !strings.Contains(manifest, "#EXT-X-START") {
			manifest = strings.Replace(manifest, "#EXT-X-VERSION:7\n", "#EXT-X-VERSION:7\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n", 1)
		}

		session.mu.Lock()
		isDone := session.done
		session.mu.Unlock()

		if isDone && !strings.Contains(manifest, "#EXT-X-ENDLIST") {
			manifest += "\n#EXT-X-ENDLIST\n"
		}

		c.String(http.StatusOK, manifest)
		return
	}

	if !fileExists(targetPath) {
		for i := 0; i < 100; i++ {
			session.mu.Lock()
			isRunning := !session.done
			session.mu.Unlock()
			if !isRunning {
				break
			}
			select {
			case <-c.Request.Context().Done():
				return
			case <-time.After(100 * time.Millisecond):
			}
			if fileExists(targetPath) {
				break
			}
		}
	}

	if !fileExists(targetPath) {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("File %s not found in session", cleanName)})
		return
	}

	switch {
	case cleanName == "init.mp4":
		c.Header("Content-Type", "video/mp4")
		c.Header("Cache-Control", "public, max-age=3600")
	case strings.HasSuffix(cleanName, ".m4s"):
		c.Header("Content-Type", "video/iso.segment")
		c.Header("Cache-Control", "public, max-age=3600")
	case strings.HasSuffix(cleanName, ".ts"):
		c.Header("Content-Type", "video/mp2t")
		c.Header("Cache-Control", "public, max-age=3600")
	}

	c.Header("Access-Control-Allow-Origin", "*")
	http.ServeFile(c.Writer, c.Request, targetPath)
}

func parseKeyframePTSOutput(out string, startSeconds float64) float64 {
	best := -1.0
	for _, line := range strings.Split(strings.TrimSpace(out), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		parts := strings.SplitN(line, ",", 2)
		ptsStr := strings.TrimSpace(parts[0])
		if ptsStr == "" || ptsStr == "N/A" {
			continue
		}
		if len(parts) == 2 {
			flags := strings.TrimSpace(parts[1])
			if flags != "" && !strings.Contains(flags, "K") {
				continue
			}
		}
		pts, err := strconv.ParseFloat(ptsStr, 64)
		if err != nil {
			continue
		}
		if pts <= startSeconds && pts > best {
			best = pts
		}
	}
	return best
}

func probeKeyframePTSWindow(ctx context.Context, filePath string, windowStart, startSeconds float64) float64 {
	if windowStart < 0 {
		windowStart = 0
	}
	interval := fmt.Sprintf("%.3f%%%.3f", windowStart, startSeconds)
	cmd := exec.CommandContext(ctx, "ffprobe",
		"-v", "error",
		"-select_streams", "v:0",
		"-read_intervals", interval,
		"-show_entries", "packet=pts_time,flags",
		"-of", "csv=p=0",
		filePath,
	)
	out, err := cmd.Output()
	if err != nil {
		log.Printf("[HLS] keyframe probe failed for %s [%s]: %v", filePath, interval, err)
		return -1
	}
	return parseKeyframePTSOutput(string(out), startSeconds)
}

func probeActualStartSeconds(ctx context.Context, filePath string, startSeconds float64) float64 {
	if startSeconds <= 0 {
		return 0
	}
	if best := probeKeyframePTSWindow(ctx, filePath, startSeconds-15, startSeconds); best >= 0 {
		return best
	}
	// Widen lookback for long-GOP HEVC/x265 encodes (>15s between keyframes)
	if startSeconds > 15 {
		if best := probeKeyframePTSWindow(ctx, filePath, startSeconds-60, startSeconds); best >= 0 {
			return best
		}
	}
	log.Printf("[HLS] keyframe probe fell back to requested startSeconds=%.3f for %s", startSeconds, filePath)
	return startSeconds
}

func (m *Manager) getVTTLock(key string) *sync.Mutex {
	m.vttMu.Lock()
	defer m.vttMu.Unlock()
	if m.vttLocks == nil {
		m.vttLocks = make(map[string]*sync.Mutex)
	}
	lk, ok := m.vttLocks[key]
	if !ok {
		lk = &sync.Mutex{}
		m.vttLocks[key] = lk
	}
	return lk
}

type flushingWriter struct {
	w       io.Writer
	flusher http.Flusher
}

func (fw *flushingWriter) Write(p []byte) (int, error) {
	n, err := fw.w.Write(p)
	if fw.flusher != nil && n > 0 {
		fw.flusher.Flush()
	}
	return n, err
}

func (m *Manager) ensureFullVTTCache(mediaFileID int, filePath string, subIndex int) error {
	if m.vttDir == "" || mediaFileID <= 0 {
		return nil
	}
	cacheKey := fmt.Sprintf("%d_%d", mediaFileID, subIndex)
	cachePath := filepath.Join(m.vttDir, cacheKey+".vtt")

	m.vttMu.Lock()
	if m.vttInflight[cacheKey] {
		m.vttMu.Unlock()
		return nil
	}
	m.vttInflight[cacheKey] = true
	m.vttMu.Unlock()

	defer func() {
		m.vttMu.Lock()
		delete(m.vttInflight, cacheKey)
		m.vttMu.Unlock()
	}()

	lk := m.getVTTLock(cacheKey)
	lk.Lock()
	defer lk.Unlock()

	if info, err := os.Stat(cachePath); err == nil && info.Size() > 0 {
		return nil
	}

	tmpPath := cachePath + ".tmp"
	cmd := exec.Command("ffmpeg",
		"-hide_banner",
		"-loglevel", "error",
		"-i", filePath,
		"-map", fmt.Sprintf("0:s:%d", subIndex),
		"-f", "webvtt",
		"-y", tmpPath,
	)
	if err := cmd.Run(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return os.Rename(tmpPath, cachePath)
}

// ServeOrExtractSubtitleVTT serves a cached full-file WebVTT, extracts MP4 tracks all at once,
// or streams MKV tracks progressively while caching in the background.
func (m *Manager) ServeOrExtractSubtitleVTT(ctx context.Context, mediaFileID int, filePath string, subIndex int, startSeconds float64, w io.Writer) error {
	if m.vttDir != "" && mediaFileID > 0 {
		cacheKey := fmt.Sprintf("%d_%d", mediaFileID, subIndex)
		cachePath := filepath.Join(m.vttDir, cacheKey+".vtt")

		// 1. Serve from disk cache immediately if available
		if info, err := os.Stat(cachePath); err == nil && info.Size() > 0 {
			if f, openErr := os.Open(cachePath); openErr == nil {
				defer f.Close()
				_, copyErr := io.Copy(w, f)
				return copyErr
			}
		}

		// 2. MP4 (non-MKV): moov/stbl allows fast full-track extraction all at once
		if !isMKV(filePath) {
			if err := m.ensureFullVTTCache(mediaFileID, filePath, subIndex); err == nil {
				if f, openErr := os.Open(cachePath); openErr == nil {
					defer f.Close()
					_, copyErr := io.Copy(w, f)
					return copyErr
				}
			}
			return m.ExtractSubtitleVTT(ctx, filePath, subIndex, 0, w)
		}

		// 3. MKV: stream immediately while caching the full track
		flusher, _ := w.(http.Flusher)
		fw := &flushingWriter{w: w, flusher: flusher}

		if startSeconds > 0 {
			// Kick off background full-file cache and stream from startSeconds using MKV Cues
			go func() {
				_ = m.ensureFullVTTCache(mediaFileID, filePath, subIndex)
			}()
			return m.ExtractSubtitleVTT(ctx, filePath, subIndex, startSeconds, fw)
		}

		// startSeconds <= 0: stream stdout directly to client while teeing to cache file
		lk := m.getVTTLock(cacheKey)
		if lk.TryLock() {
			tmpPath := cachePath + ".tmp"
			tmpFile, createErr := os.Create(tmpPath)
			if createErr == nil {
				cmd := exec.CommandContext(ctx, "ffmpeg",
					"-hide_banner",
					"-loglevel", "error",
					"-i", filePath,
					"-map", fmt.Sprintf("0:s:%d", subIndex),
					"-f", "webvtt",
					"-",
				)
				cmd.Stdout = io.MultiWriter(fw, tmpFile)
				runErr := cmd.Run()
				_ = tmpFile.Close()
				if runErr == nil {
					_ = os.Rename(tmpPath, cachePath)
				} else {
					_ = os.Remove(tmpPath)
				}
				lk.Unlock()
				return runErr
			}
			lk.Unlock()
		}
		return m.ExtractSubtitleVTT(ctx, filePath, subIndex, 0, fw)
	}

	return m.ExtractSubtitleVTT(ctx, filePath, subIndex, startSeconds, w)
}

// ExtractSubtitleVTT extracts a subtitle stream to WebVTT on-the-fly and writes it to w.
func (m *Manager) ExtractSubtitleVTT(ctx context.Context, filePath string, subIndex int, startSeconds float64, w io.Writer) error {
	args := []string{
		"-hide_banner",
		"-loglevel", "error",
	}

	if startSeconds > 0 {
		args = append(args, "-ss", fmt.Sprintf("%.3f", startSeconds), "-copyts")
	}

	args = append(args,
		"-i", filePath,
		"-map", fmt.Sprintf("0:s:%d", subIndex),
		"-f", "webvtt",
		"-",
	)

	cmd := exec.CommandContext(ctx, "ffmpeg", args...)
	cmd.Stdout = w
	return cmd.Run()
}

func (m *Manager) cleanupLoop() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for range ticker.C {
		m.mu.Lock()
		now := time.Now()
		for id, session := range m.sessions {
			session.mu.Lock()
			idle := now.Sub(session.LastAccess)
			if idle > 15*time.Minute {
				session.Cancel()
				_ = os.RemoveAll(session.Dir)
				delete(m.sessions, id)
				log.Printf("[HLS] Cleaned up idle session %s for client [%s] (idle: %v)", id, session.ClientKey, idle)
			}
			session.mu.Unlock()
		}
		m.mu.Unlock()
	}
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}
