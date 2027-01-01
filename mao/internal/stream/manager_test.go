package stream

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func createSampleSubtitledMedia(t *testing.T, dir, name, codec string) string {
	t.Helper()
	srtPath := filepath.Join(dir, "sub.srt")
	if err := os.WriteFile(srtPath, []byte("1\n00:00:00,100 --> 00:00:01,500\nHello World\n"), 0644); err != nil {
		t.Fatal(err)
	}
	outPath := filepath.Join(dir, name)
	cmd := exec.Command("ffmpeg",
		"-hide_banner", "-loglevel", "error",
		"-f", "lavfi", "-i", "color=c=black:s=160x90:d=2",
		"-i", srtPath,
		"-c:v", "libx264", "-t", "2",
		"-c:s", codec,
		"-y", outPath,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("ffmpeg failed creating %s: %v (%s)", name, err, string(out))
	}
	return outPath
}

func TestStreamManagerServeSessionAndVTT(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tmp := t.TempDir()
	vttDir := filepath.Join(tmp, "vtt")
	if err := os.MkdirAll(vttDir, 0755); err != nil {
		t.Fatal(err)
	}

	var progCalls atomic.Int32
	mgr := NewManager()
	mgr.vttDir = vttDir
	mgr.SetProgressCallback(func(_ context.Context, _ int, _ int, _ int, _ *int, _ *int, _ int, _ int) {
		progCalls.Add(1)
	})

	// 1. Unknown session returns 404
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/hls/missing/master.m3u8", nil)
	mgr.ServeSessionFile(c, "missing", "master.m3u8")
	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for missing session, got %d", w.Code)
	}

	// 2. Register a synthetic session with playlist + segment to test master.m3u8, progressCb, calculateSegmentPosition, and StopSession
	sessDir := filepath.Join(tmp, "sess1")
	if err := os.MkdirAll(sessDir, 0755); err != nil {
		t.Fatal(err)
	}
	m3u8 := "#EXTM3U\n#EXTINF:4.000,\nsegment_0000.m4s\n#EXTINF:3.500,\nsegment_0001.m4s\n"
	if err := os.WriteFile(filepath.Join(sessDir, "stream.m3u8"), []byte(m3u8), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sessDir, "segment_0001.m4s"), []byte("segdata"), 0644); err != nil {
		t.Fatal(err)
	}

	sess := &Session{
		ID:              "sess1",
		ClientKey:       "client1",
		MediaFileID:     10,
		MovieID:         20,
		ProfileID:       30,
		Dir:             sessDir,
		StartSeconds:    10,
		DurationSeconds: 120,
		CreatedAt:       time.Now().Add(-10 * time.Second),
		LastAccess:      time.Now(),
		Cancel:          func() {},
	}
	mgr.mu.Lock()
	mgr.sessions["sess1"] = sess
	mgr.mu.Unlock()

	if pos := sess.calculateSegmentPosition(1); pos != 14 {
		t.Fatalf("expected segment_0001 position 14, got %d", pos)
	}
	if pos := sess.calculateSegmentPosition(99); pos != 17 {
		t.Fatalf("expected fallback segment position 17, got %d", pos)
	}

	// master.m3u8 with token
	w = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/hls/sess1/master.m3u8?token=abc", nil)
	mgr.ServeSessionFile(c, "sess1", "master.m3u8")
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte("?token=abc")) {
		t.Fatalf("expected master.m3u8 with token, got %d %s", w.Code, w.Body.String())
	}

	// stream.m3u8
	w = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/hls/sess1/stream.m3u8", nil)
	mgr.ServeSessionFile(c, "sess1", "stream.m3u8")
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for stream.m3u8, got %d", w.Code)
	}

	// segment_0001.m4s triggers progressCb
	w = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/hls/sess1/segment_0001.m4s", nil)
	mgr.ServeSessionFile(c, "sess1", "segment_0001.m4s")
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for segment_0001.m4s, got %d", w.Code)
	}
	time.Sleep(30 * time.Millisecond)
	if progCalls.Load() != 1 {
		t.Fatalf("expected 1 progressCb call, got %d", progCalls.Load())
	}

	// StopSession removes session
	mgr.StopSession("sess1")
	w = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/api/hls/sess1/stream.m3u8", nil)
	mgr.ServeSessionFile(c, "sess1", "stream.m3u8")
	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after StopSession, got %d", w.Code)
	}

	// 3. Subtitle VTT extraction & caching for MP4 and MKV
	mp4Path := createSampleSubtitledMedia(t, tmp, "sample.mp4", "mov_text")
	mkvPath := createSampleSubtitledMedia(t, tmp, "sample.mkv", "srt")

	var buf bytes.Buffer
	if err := mgr.ServeOrExtractSubtitleVTT(context.Background(), 101, mp4Path, 0, 0, &buf); err != nil {
		t.Fatalf("MP4 ServeOrExtractSubtitleVTT failed: %v", err)
	}
	if !bytes.Contains(buf.Bytes(), []byte("WEBVTT")) {
		t.Fatalf("expected WEBVTT output for MP4, got %q", buf.String())
	}
	// Second call hits disk cache
	buf.Reset()
	if err := mgr.ServeOrExtractSubtitleVTT(context.Background(), 101, mp4Path, 0, 0, &buf); err != nil {
		t.Fatalf("MP4 cached ServeOrExtractSubtitleVTT failed: %v", err)
	}
	if !bytes.Contains(buf.Bytes(), []byte("Hello World")) {
		t.Fatalf("expected cached subtitle text, got %q", buf.String())
	}

	// MKV progressive stream with startSeconds=0 (writes + caches)
	buf.Reset()
	w = httptest.NewRecorder()
	if err := mgr.ServeOrExtractSubtitleVTT(context.Background(), 102, mkvPath, 0, 0, w); err != nil {
		t.Fatalf("MKV ServeOrExtractSubtitleVTT(0) failed: %v", err)
	}
	if !bytes.Contains(w.Body.Bytes(), []byte("WEBVTT")) {
		t.Fatalf("expected WEBVTT output for MKV, got %q", w.Body.String())
	}

	// MKV progressive stream with startSeconds>0
	w = httptest.NewRecorder()
	if err := mgr.ServeOrExtractSubtitleVTT(context.Background(), 103, mkvPath, 0, 0.5, w); err != nil {
		t.Fatalf("MKV ServeOrExtractSubtitleVTT(0.5) failed: %v", err)
	}
	time.Sleep(100 * time.Millisecond)

	// Without vttDir (direct ExtractSubtitleVTT)
	mgrNoCache := NewManager()
	mgrNoCache.vttDir = ""
	buf.Reset()
	if err := mgrNoCache.ServeOrExtractSubtitleVTT(context.Background(), 0, mp4Path, 0, 0, &buf); err != nil {
		t.Fatalf("direct ServeOrExtractSubtitleVTT failed: %v", err)
	}
	if !bytes.Contains(buf.Bytes(), []byte("WEBVTT")) {
		t.Fatalf("expected WEBVTT output without cache, got %q", buf.String())
	}
}

func TestParseKeyframePTSOutput(t *testing.T) {
	if got := parseKeyframePTSOutput("N/A\n1180.500,\n1196.250,\n1204.000\n", 1200.0); got != 1196.25 {
		t.Fatalf("expected 1196.25, got %v", got)
	}
	if got := parseKeyframePTSOutput("N/A\n1205.0\n", 1200.0); got != -1 {
		t.Fatalf("expected -1 when no keyframe <= startSeconds, got %v", got)
	}
	if got := parseKeyframePTSOutput("", 1200.0); got != -1 {
		t.Fatalf("expected -1 for empty output, got %v", got)
	}
	// Demuxer packet format (pts_time,flags): must ignore non-keyframe packets (flags lacking 'K')
	if got := parseKeyframePTSOutput("1180.500,K__\n1196.250,K__\n1199.000,___\n1204.000,K__\n", 1200.0); got != 1196.25 {
		t.Fatalf("expected 1196.25 from packet flags, got %v", got)
	}
	// Reversed column order tolerance or empty flags: skip non-keyframe
	if got := parseKeyframePTSOutput("1195.000,___\n1198.000,___\n", 1200.0); got != -1 {
		t.Fatalf("expected -1 when no packet has keyframe flag, got %v", got)
	}
}

func TestGetOrCreateSessionTimeout(t *testing.T) {
	if DefaultReadyTimeout < 30*time.Second {
		t.Fatalf("DefaultReadyTimeout = %v, want >= 30s", DefaultReadyTimeout)
	}

	// Fake ffmpeg that stalls so initial readiness times out.
	binDir := t.TempDir()
	fakeFFmpeg := filepath.Join(binDir, "ffmpeg")
	script := "#!/bin/sh\nsleep 5\n"
	if err := os.WriteFile(fakeFFmpeg, []byte(script), 0755); err != nil {
		t.Fatalf("write fake ffmpeg: %v", err)
	}
	t.Setenv("PATH", binDir+string(os.PathListSeparator)+os.Getenv("PATH"))

	mgr := NewManager()
	mgr.readyTimeout = 80 * time.Millisecond

	_, err := mgr.GetOrCreateSession("client-timeout", 999, 1, 1, nil, nil, "/tmp/dummy.mkv", 0, 0, 100, "hevc", TranscodePlan{UseFMP4: true})
	if err == nil {
		t.Fatalf("expected timeout error, got nil")
	}
	if !errors.Is(err, ErrSessionTimeout) {
		t.Fatalf("expected ErrSessionTimeout, got: %v", err)
	}
}

func TestBuildFfmpegArgsIncludesHlsInitTime(t *testing.T) {
	s := &Session{
		FilePath:   "/tmp/movie.mkv",
		AudioIndex: 0,
		Dir:        t.TempDir(),
		VideoCodec: "hevc",
		Plan:       TranscodePlan{UseFMP4: true},
	}
	args := buildFfmpegArgs(s)
	foundInit := false
	foundTime := false
	for i := 0; i < len(args)-1; i++ {
		if args[i] == "-hls_init_time" && args[i+1] == "2" {
			foundInit = true
		}
		if args[i] == "-hls_time" && args[i+1] == "4" {
			foundTime = true
		}
	}
	if !foundInit || !foundTime {
		t.Fatalf("expected -hls_init_time 2 and -hls_time 4 in args, got: %v", args)
	}
}

func TestGetOrCreateSessionWaitsForProbeDoneOnReuse(t *testing.T) {
	mgr := NewManager()
	ready := make(chan struct{})
	close(ready)
	probeDone := make(chan struct{})

	clientKey := "tv-client"
	plan := TranscodePlan{UseFMP4: true}
	sessionID := "c" + hashKey(clientKey) + "_m155_a0_" + plan.ProfileKey() + "_s224"

	existing := &Session{
		ID:                 sessionID,
		ClientKey:          clientKey,
		MediaFileID:        155,
		StartSeconds:       224,
		ActualStartSeconds: 224,
		Ready:              ready,
		probeDone:          probeDone,
	}
	mgr.sessions[sessionID] = existing

	go func() {
		time.Sleep(60 * time.Millisecond)
		existing.mu.Lock()
		existing.ActualStartSeconds = 220.22
		existing.mu.Unlock()
		close(probeDone)
	}()

	got, err := mgr.GetOrCreateSession(clientKey, 155, 1, 1, nil, nil, "/tmp/tdk.mp4", 0, 224, 9130, "hevc", plan)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got.ActualStartSeconds != 220.22 {
		t.Fatalf("expected reused session to wait for probeDone and return ActualStartSeconds=220.22, got %v", got.ActualStartSeconds)
	}
}
