package stream

import (
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// Session represents an active FFmpeg HLS remuxing session.
type Session struct {
	ID           string
	MediaFileID  int
	FilePath     string
	AudioIndex   int
	StartSeconds float64
	Dir          string
	Cmd          *exec.Cmd
	Cancel       context.CancelFunc
	LastAccess   time.Time
	Ready        chan struct{}
	Err          error
	mu           sync.Mutex
	done         bool
}

// Manager manages active HLS streaming sessions and subtitle extractions.
type Manager struct {
	sessions map[string]*Session
	mu       sync.Mutex
	baseDir  string
}

// NewManager creates a new stream manager and starts the background cleanup task.
func NewManager() *Manager {
	baseDir := filepath.Join(os.TempDir(), "mao-hls")
	_ = os.MkdirAll(baseDir, 0755)

	m := &Manager{
		sessions: make(map[string]*Session),
		baseDir:  baseDir,
	}

	go m.cleanupLoop()
	return m
}

// GetOrCreateSession gets or creates an HLS remuxing session for the given media file and audio track.
func (m *Manager) GetOrCreateSession(mediaFileID int, filePath string, audioIndex int, startSeconds float64) (*Session, error) {
	sessionID := fmt.Sprintf("m%d_a%d_s%d", mediaFileID, audioIndex, int(startSeconds))

	m.mu.Lock()
	if s, exists := m.sessions[sessionID]; exists {
		s.mu.Lock()
		if !s.done && s.Err == nil {
			s.LastAccess = time.Now()
			s.mu.Unlock()
			m.mu.Unlock()
			return s, nil
		}
		s.mu.Unlock()
	}

	sessionDir := filepath.Join(m.baseDir, sessionID)
	_ = os.RemoveAll(sessionDir)
	if err := os.MkdirAll(sessionDir, 0755); err != nil {
		m.mu.Unlock()
		return nil, fmt.Errorf("failed to create session directory: %w", err)
	}

	ctx, cancel := context.WithCancel(context.Background())

	session := &Session{
		ID:           sessionID,
		MediaFileID:  mediaFileID,
		FilePath:     filePath,
		AudioIndex:   audioIndex,
		StartSeconds: startSeconds,
		Dir:          sessionDir,
		Cancel:       cancel,
		LastAccess:   time.Now(),
		Ready:        make(chan struct{}),
	}
	m.sessions[sessionID] = session
	m.mu.Unlock()

	// Launch FFmpeg
	go m.startFfmpeg(ctx, session)

	// Wait up to 5 seconds for stream.m3u8 and init.mp4 to be generated
	select {
	case <-session.Ready:
		if session.Err != nil {
			return nil, session.Err
		}
		return session, nil
	case <-time.After(5 * time.Second):
		// Check if files exist despite timeout
		m3u8Path := filepath.Join(sessionDir, "stream.m3u8")
		initPath := filepath.Join(sessionDir, "init.mp4")
		if fileExists(m3u8Path) && fileExists(initPath) {
			return session, nil
		}
		return nil, fmt.Errorf("timed out waiting for HLS stream generation")
	}
}

func (m *Manager) startFfmpeg(ctx context.Context, s *Session) {
	args := []string{
		"-hide_banner",
		"-loglevel", "warning",
	}

	if s.StartSeconds > 0 {
		args = append(args, "-ss", fmt.Sprintf("%.3f", s.StartSeconds))
	}

	args = append(args,
		"-i", s.FilePath,
		"-map", "0:v:0", "-c:v", "copy",
	)

	if s.AudioIndex >= 0 {
		args = append(args,
			"-map", fmt.Sprintf("0:a:%d", s.AudioIndex), "-c:a", "copy",
		)
	}

	args = append(args,
		"-f", "hls",
		"-hls_time", "4",
		"-hls_playlist_type", "event",
		"-hls_segment_type", "fmp4",
		"-hls_fmp4_init_filename", "init.mp4",
		"-hls_segment_filename", filepath.Join(s.Dir, "segment_%04d.m4s"),
		filepath.Join(s.Dir, "stream.m3u8"),
	)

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

	// Poll for init.mp4 and stream.m3u8
	go func() {
		initPath := filepath.Join(s.Dir, "init.mp4")
		m3u8Path := filepath.Join(s.Dir, "stream.m3u8")

		for i := 0; i < 50; i++ {
			if fileExists(initPath) && fileExists(m3u8Path) {
				// Ensure init.mp4 has non-zero size
				if fi, err := os.Stat(initPath); err == nil && fi.Size() > 0 {
					select {
					case <-s.Ready:
					default:
						close(s.Ready)
					}
					return
				}
			}
			time.Sleep(100 * time.Millisecond)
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

	if !fileExists(targetPath) {
		// If segment file doesn't exist yet, wait briefly if session is still running
		session.mu.Lock()
		isRunning := !session.done
		session.mu.Unlock()

		if isRunning {
			for i := 0; i < 30; i++ {
				time.Sleep(100 * time.Millisecond)
				if fileExists(targetPath) {
					break
				}
			}
		}
	}

	if !fileExists(targetPath) {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("File %s not found in session", cleanName)})
		return
	}

	switch {
	case strings.HasSuffix(cleanName, ".m3u8"):
		c.Header("Content-Type", "application/vnd.apple.mpegurl")
		c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
	case cleanName == "init.mp4":
		c.Header("Content-Type", "video/mp4")
		c.Header("Cache-Control", "public, max-age=3600")
	case strings.HasSuffix(cleanName, ".m4s"):
		c.Header("Content-Type", "video/iso.segment")
		c.Header("Cache-Control", "public, max-age=3600")
	}

	c.Header("Access-Control-Allow-Origin", "*")
	http.ServeFile(c.Writer, c.Request, targetPath)
}

// ExtractSubtitleVTT extracts a subtitle stream to WebVTT on-the-fly and writes it to w.
func (m *Manager) ExtractSubtitleVTT(ctx context.Context, filePath string, subIndex int, w io.Writer) error {
	args := []string{
		"-hide_banner",
		"-loglevel", "error",
		"-i", filePath,
		"-map", fmt.Sprintf("0:s:%d", subIndex),
		"-f", "webvtt",
		"-",
	}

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
			if idle > 3*time.Minute {
				session.Cancel()
				_ = os.RemoveAll(session.Dir)
				delete(m.sessions, id)
				log.Printf("[HLS] Cleaned up idle session %s (idle: %v)", id, idle)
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
