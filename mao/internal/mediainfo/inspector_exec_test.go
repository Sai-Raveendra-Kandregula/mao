package mediainfo

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestNewInspectorAndInspectWithMockBinary(t *testing.T) {
	insDefault := NewInspector()
	if insDefault.binPath == "" {
		t.Fatalf("expected non-empty binPath")
	}

	dir := t.TempDir()
	scriptPath := filepath.Join(dir, "fake-mediainfo.sh")
	script := `#!/bin/sh
cat <<'EOF'
{
  "media": {
    "track": [
      {"@type": "General", "Format": "Matroska", "Duration": "7200.5", "OverallBitRate": "20000000"},
      {"@type": "Video", "Format": "HEVC", "Width": "3840", "Height": "2160", "HDR_Format": "Dolby Vision", "HDR_Format_Compatibility": "HDR10"},
      {"@type": "Audio", "Format": "MLP FBA", "Format_Commercial_IfAny": "Dolby TrueHD with Dolby Atmos", "Channels": "8"}
    ]
  }
}
EOF
`
	if err := os.WriteFile(scriptPath, []byte(script), 0755); err != nil {
		t.Fatalf("write script: %v", err)
	}

	ins := &Inspector{binPath: scriptPath}
	summary, err := ins.Inspect(context.Background(), filepath.Join(dir, "movie.mkv"))
	if err != nil {
		t.Fatalf("Inspect failed: %v", err)
	}
	if summary.Container != "Matroska" || summary.DurationSeconds != 7200 || summary.ResolutionLabel != "4K UHD" || summary.AudioChannels != "7.1" || summary.HDRFormat != "Dolby Vision / HDR10" {
		t.Fatalf("unexpected summary: %+v", summary)
	}

	// Non-existent binary returns error
	badIns := &Inspector{binPath: filepath.Join(dir, "does-not-exist")}
	if _, err := badIns.Inspect(context.Background(), "x.mkv"); err == nil {
		t.Fatalf("expected error for missing binary")
	}
}

func TestExtractChaptersAndThumbnails(t *testing.T) {
	dir := t.TempDir()
	metaPath := filepath.Join(dir, "chapters.txt")
	meta := ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=2000\ntitle=Intro\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=2000\nEND=8000\ntitle=Main\n"
	if err := os.WriteFile(metaPath, []byte(meta), 0644); err != nil {
		t.Fatal(err)
	}
	vidPath := filepath.Join(dir, "chapters.mp4")
	cmd := exec.Command("ffmpeg",
		"-hide_banner", "-loglevel", "error",
		"-f", "lavfi", "-i", "color=c=blue:s=160x90:d=8",
		"-i", metaPath,
		"-map_metadata", "1",
		"-c:v", "libx264", "-t", "8",
		"-y", vidPath,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("ffmpeg chapters failed: %v (%s)", err, string(out))
	}

	chapters := ExtractChapters(context.Background(), vidPath)
	if len(chapters) != 2 || chapters[0].Title != "Intro" || chapters[1].Title != "Main" {
		t.Fatalf("unexpected chapters: %+v", chapters)
	}

	// Non-existent file -> nil
	if got := ExtractChapters(context.Background(), filepath.Join(dir, "missing.mp4")); got != nil {
		t.Fatalf("expected nil for missing file, got %+v", got)
	}

	mediaDir := filepath.Join(dir, "media")
	updated := ExtractChapterThumbnails(context.Background(), vidPath, chapters, mediaDir, 42, false)
	if len(updated) != 2 || updated[0].ThumbnailURL != "/images/chapters/42/chapter_1.jpg" || updated[1].ThumbnailURL != "/images/chapters/42/chapter_2.jpg" {
		t.Fatalf("unexpected chapter thumbnails: %+v", updated)
	}
	// Second run hits existing thumbnail files
	cached := ExtractChapterThumbnails(context.Background(), vidPath, chapters, mediaDir, 42, false)
	if cached[0].ThumbnailURL != "/images/chapters/42/chapter_1.jpg" {
		t.Fatalf("expected cached thumbnail URL, got %+v", cached)
	}
	// Guard cases: empty chapters / empty mediaDir / invalid ID
	if got := ExtractChapterThumbnails(context.Background(), vidPath, nil, mediaDir, 42, false); got != nil {
		t.Fatalf("expected nil for empty chapters")
	}
}
