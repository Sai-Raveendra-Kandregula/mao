package stream

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func dirExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

func TestManagerSingleSessionPerClientPolicy(t *testing.T) {
	mgr := NewManager()

	client1 := "192.168.1.50|Mozilla/5.0 (Web0S; SmartTV)"
	client2 := "192.168.1.100|Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"

	s1ID := fmt.Sprintf("c%s_m1_a0_s0", hashKey(client1))
	s1 := &Session{
		ID:           s1ID,
		ClientKey:    client1,
		MediaFileID:  1,
		AudioIndex:   0,
		StartSeconds: 0,
		Dir:          filepath.Join(mgr.baseDir, s1ID),
		Cancel:       func() {},
		LastAccess:   time.Now(),
		Ready:        make(chan struct{}),
	}
	_ = os.MkdirAll(s1.Dir, 0755)

	s2ID := fmt.Sprintf("c%s_m1_a0_s0", hashKey(client2))
	s2 := &Session{
		ID:           s2ID,
		ClientKey:    client2,
		MediaFileID:  1,
		AudioIndex:   0,
		StartSeconds: 0,
		Dir:          filepath.Join(mgr.baseDir, s2ID),
		Cancel:       func() {},
		LastAccess:   time.Now(),
		Ready:        make(chan struct{}),
	}
	_ = os.MkdirAll(s2.Dir, 0755)

	mgr.mu.Lock()
	mgr.sessions[s1.ID] = s1
	mgr.sessions[s2.ID] = s2
	mgr.mu.Unlock()

	// Both clients streaming the same media file concurrently should have separate sessions
	mgr.mu.Lock()
	if len(mgr.sessions) != 2 {
		t.Fatalf("expected 2 active sessions for 2 distinct clients, got %d", len(mgr.sessions))
	}
	mgr.mu.Unlock()

	// Client 1 seeks or switches to media file 2: Client 1's previous session must be cancelled
	newS1ID := fmt.Sprintf("c%s_m2_a0_s120", hashKey(client1))
	mgr.mu.Lock()
	for id, s := range mgr.sessions {
		if s.ClientKey == client1 && id != newS1ID {
			s.Cancel()
			_ = os.RemoveAll(s.Dir)
			delete(mgr.sessions, id)
		}
	}
	mgr.mu.Unlock()

	mgr.mu.Lock()
	// Client 1's old session should be gone
	if _, exists := mgr.sessions[s1ID]; exists {
		t.Errorf("expected client1 previous session %s to be deleted", s1ID)
	}
	// Client 2's session should remain intact!
	if _, exists := mgr.sessions[s2ID]; !exists {
		t.Errorf("expected client2 session %s to remain active", s2ID)
	}
	mgr.mu.Unlock()

	if dirExists(s1.Dir) {
		t.Errorf("expected client1 directory %s to be deleted from disk", s1.Dir)
	}
	if !dirExists(s2.Dir) {
		t.Errorf("expected client2 directory %s to remain on disk", s2.Dir)
	}

	// Client 2 calls StopClientSession
	mgr.StopClientSession(client2)

	mgr.mu.Lock()
	if len(mgr.sessions) != 0 {
		t.Errorf("expected 0 sessions after client2 stopped, got %d", len(mgr.sessions))
	}
	mgr.mu.Unlock()

	if dirExists(s2.Dir) {
		t.Errorf("expected client2 directory %s to be removed after StopClientSession", s2.Dir)
	}
}

func TestExtractSubtitleVTTCommandContext(t *testing.T) {
	mgr := NewManager()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Millisecond)
	defer cancel()

	// Test with non-existent file: should fail gracefully
	err := mgr.ExtractSubtitleVTT(ctx, "/nonexistent/test.mkv", 0, 10.0, nil)
	if err == nil {
		t.Errorf("expected error for non-existent file, got nil")
	}
}

func TestServeSessionFileEventPlaylist(t *testing.T) {
	gin.SetMode(gin.TestMode)
	mgr := NewManager()

	client := "192.168.1.50|TestBrowser"
	sID := "test_session_event"
	s := &Session{
		ID:              sID,
		ClientKey:       client,
		MediaFileID:     1,
		AudioIndex:      0,
		StartSeconds:    10.0,
		DurationSeconds: 22.0,
		Dir:             filepath.Join(mgr.baseDir, sID),
		Cancel:          func() {},
		LastAccess:      time.Now(),
		Ready:           make(chan struct{}),
	}
	_ = os.MkdirAll(s.Dir, 0755)
	defer os.RemoveAll(s.Dir)

	m3u8Content := "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:5\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:4.254000,\nsegment_0000.m4s\n"
	_ = os.WriteFile(filepath.Join(s.Dir, "stream.m3u8"), []byte(m3u8Content), 0644)

	mgr.mu.Lock()
	mgr.sessions[sID] = s
	mgr.mu.Unlock()

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req, _ := http.NewRequest(http.MethodGet, "/api/hls/test_session_event/stream.m3u8", nil)
	c.Request = req

	mgr.ServeSessionFile(c, sID, "stream.m3u8")

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", w.Code)
	}

	body := w.Body.String()
	if !strings.Contains(body, "#EXT-X-PLAYLIST-TYPE:EVENT") {
		t.Errorf("expected playlist to have EVENT type, got:\n%s", body)
	}
	if !strings.Contains(body, "#EXT-X-START:TIME-OFFSET=0,PRECISE=YES") {
		t.Errorf("expected playlist to have TIME-OFFSET=0, got:\n%s", body)
	}
	if !strings.Contains(body, "segment_0000.m4s") {
		t.Errorf("expected playlist to contain segment_0000.m4s, got:\n%s", body)
	}
}

func TestServeSessionFileFallbackPlaylist(t *testing.T) {
	gin.SetMode(gin.TestMode)
	mgr := NewManager()

	client := "192.168.1.50|TestBrowser"
	sID := "test_session_fallback"
	s := &Session{
		ID:              sID,
		ClientKey:       client,
		MediaFileID:     1,
		AudioIndex:      0,
		StartSeconds:    0,
		DurationSeconds: 0, // duration unknown -> fallback to FFmpeg's stream.m3u8
		Dir:             filepath.Join(mgr.baseDir, sID),
		Cancel:          func() {},
		LastAccess:      time.Now(),
		Ready:           make(chan struct{}),
		done:            true,
	}
	_ = os.MkdirAll(s.Dir, 0755)
	defer os.RemoveAll(s.Dir)

	mockPlaylist := `#EXTM3U
#EXT-X-VERSION:7
#EXT-X-TARGETDURATION:5
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-PLAYLIST-TYPE:EVENT
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MAP:URI="init.mp4"
#EXTINF:4.120000,
segment_0000.m4s
#EXTINF:3.980000,
segment_0001.m4s
`
	_ = os.WriteFile(filepath.Join(s.Dir, "stream.m3u8"), []byte(mockPlaylist), 0644)

	mgr.mu.Lock()
	mgr.sessions[sID] = s
	mgr.mu.Unlock()

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req, _ := http.NewRequest(http.MethodGet, "/api/hls/test_session_fallback/stream.m3u8", nil)
	c.Request = req

	mgr.ServeSessionFile(c, sID, "stream.m3u8")

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", w.Code)
	}

	body := w.Body.String()
	if !strings.Contains(body, "#EXT-X-START:TIME-OFFSET=0,PRECISE=YES") {
		t.Errorf("expected fallback playlist to have START tag, got:\n%s", body)
	}
	if !strings.Contains(body, "#EXT-X-ENDLIST") {
		t.Errorf("expected fallback playlist to have ENDLIST appended when done, got:\n%s", body)
	}
}

func TestBuildFfmpegArgs_MKVOnlyFmp4(t *testing.T) {
	mkvArgs := strings.Join(buildFfmpegArgs(&Session{
		Dir:      "/tmp/hls",
		FilePath: "/media/Movie.MKV",
	}), " ")
	if !strings.Contains(mkvArgs, "-hls_segment_type fmp4") || !strings.Contains(mkvArgs, "init.mp4") || !strings.Contains(mkvArgs, "segment_%04d.m4s") {
		t.Fatalf("expected MKV args to use fmp4/init.mp4/m4s, got: %s", mkvArgs)
	}

	mp4Args := strings.Join(buildFfmpegArgs(&Session{
		Dir:      "/tmp/hls",
		FilePath: "/media/Movie.mp4",
	}), " ")
	if strings.Contains(mp4Args, "fmp4") || strings.Contains(mp4Args, "init.mp4") || !strings.Contains(mp4Args, "segment_%04d.ts") {
		t.Fatalf("expected non-MKV args to omit fmp4/init.mp4 and use .ts segments, got: %s", mp4Args)
	}
}
