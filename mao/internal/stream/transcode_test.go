package stream

import (
	"slices"
	"testing"
)

func TestNormalizeCodecs(t *testing.T) {
	videoCases := map[string]string{
		"HEVC":   "hevc",
		"h265":   "hevc",
		"AVC":    "h264",
		"H.264":  "h264",
		"VP9":    "vp9",
		"AV1":    "av1",
		"MPEG-4": "mpeg4",
	}
	for in, want := range videoCases {
		if got := NormalizeVideoCodec(in); got != want {
			t.Errorf("NormalizeVideoCodec(%q) = %q, want %q", in, got, want)
		}
	}

	audioCases := map[string]string{
		"E-AC-3":     "eac3",
		"E-AC-3 JOC": "eac3",
		"AC-3":       "ac3",
		"MLP FBA":    "truehd",
		"DTS XLL":    "dts",
		"AAC LC":     "aac",
		"Opus":       "opus",
		"FLAC":       "flac",
		"MPEG Audio": "mp3",
	}
	for in, want := range audioCases {
		if got := NormalizeAudioCodec(in); got != want {
			t.Errorf("NormalizeAudioCodec(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestResolveTranscodePlanAudioCascade(t *testing.T) {
	// 1. Supported source codec -> direct copy
	plan := ResolveTranscodePlan("AVC", "E-AC-3", 6, "/movies/test.mkv", &Capabilities{
		VideoCodecs:        []string{"h264", "hevc"},
		AudioCodecs:        []string{"eac3", "ac3", "aac"},
		AudioChannelCodecs: map[string]int{"eac3": 6, "ac3": 6, "aac": 2},
	})
	if !plan.VideoCopy || !plan.AudioCopy {
		t.Fatalf("expected direct copy for both video and audio, got %+v", plan)
	}

	// 2. Unsupported TrueHD 7.1 -> DD+ 5.1 first in cascade
	plan = ResolveTranscodePlan("HEVC", "MLP FBA", 8, "/movies/test.mkv", &Capabilities{
		VideoCodecs:        []string{"h264", "hevc"},
		AudioCodecs:        []string{"eac3", "ac3", "aac"},
		AudioChannelCodecs: map[string]int{"eac3": 6, "ac3": 6, "aac": 2},
	})
	if !plan.VideoCopy || plan.AudioCopy || plan.TargetAudioCodec != "eac3" || plan.TargetAudioCh != 6 {
		t.Fatalf("expected video copy + eac3 5.1 transcode, got %+v", plan)
	}

	// 3. Unsupported DTS 5.1, no DD+, supports DD 5.1 -> DD 5.1
	plan = ResolveTranscodePlan("AVC", "DTS", 6, "/movies/test.mp4", &Capabilities{
		VideoCodecs:        []string{"h264"},
		AudioCodecs:        []string{"ac3", "aac"},
		AudioChannelCodecs: map[string]int{"ac3": 6, "aac": 2},
	})
	if plan.TargetAudioCodec != "ac3" || plan.TargetAudioCh != 6 || !plan.UseFMP4 {
		t.Fatalf("expected ac3 5.1 with fMP4, got %+v", plan)
	}

	// 4. Unsupported DTS 5.1, only AAC 5.1 -> AAC 5.1
	plan = ResolveTranscodePlan("AVC", "DTS", 6, "/movies/test.mp4", &Capabilities{
		VideoCodecs:        []string{"h264"},
		AudioCodecs:        []string{"aac"},
		AudioChannelCodecs: map[string]int{"aac": 6},
	})
	if plan.TargetAudioCodec != "aac" || plan.TargetAudioCh != 6 {
		t.Fatalf("expected aac 5.1, got %+v", plan)
	}

	// 5. Unsupported DTS 5.1, only AAC 2.0 -> AAC 2.0 fallback
	plan = ResolveTranscodePlan("AVC", "DTS", 6, "/movies/test.mp4", &Capabilities{
		VideoCodecs:        []string{"h264"},
		AudioCodecs:        []string{"aac"},
		AudioChannelCodecs: map[string]int{"aac": 2},
	})
	if plan.TargetAudioCodec != "aac" || plan.TargetAudioCh != 2 || plan.UseFMP4 {
		t.Fatalf("expected aac 2.0 with TS segments for mp4, got %+v", plan)
	}

	// 6. Browser without AAC -> lightest stereo fallback (opus over fMP4)
	plan = ResolveTranscodePlan("AVC", "DTS", 6, "/movies/test.mp4", &Capabilities{
		VideoCodecs: []string{"h264"},
		AudioCodecs: []string{"opus", "mp3"},
	})
	if plan.TargetAudioCodec != "opus" || plan.TargetAudioCh != 2 || !plan.UseFMP4 {
		t.Fatalf("expected opus 2.0 with fMP4 lightest fallback, got %+v", plan)
	}

	// 7. DTS-HD 7.1 (8ch) on client supporting DTS 5.1 (6ch) -> direct copy via 5.1 core
	plan = ResolveTranscodePlan("AVC", "DTS XLL", 8, "/movies/test.mkv", &Capabilities{
		VideoCodecs:        []string{"h264"},
		AudioCodecs:        []string{"dts", "aac"},
		AudioChannelCodecs: map[string]int{"dts": 6, "aac": 2},
	})
	if !plan.AudioCopy || plan.TargetAudioCodec != "copy" {
		t.Fatalf("expected direct copy for DTS-HD 7.1 on 5.1 DTS client, got %+v", plan)
	}
}

func TestResolveTranscodePlanVideoFallbackAndArgs(t *testing.T) {
	// Unsupported HEVC video on H.264-only browser -> lightest encode (libx264)
	plan := ResolveTranscodePlan("HEVC", "AAC", 2, "/movies/test.mp4", &Capabilities{
		VideoCodecs:        []string{"h264", "vp9"},
		AudioCodecs:        []string{"aac"},
		AudioChannelCodecs: map[string]int{"aac": 2},
	})
	if plan.VideoCopy || plan.TargetVideoCodec != "h264" || !plan.AudioCopy {
		t.Fatalf("expected h264 video transcode + aac audio copy, got %+v", plan)
	}

	s := &Session{
		FilePath:     "/movies/test.mp4",
		AudioIndex:   0,
		StartSeconds: 120,
		Dir:          "/tmp/test-hls",
		Plan:         plan,
	}
	args := buildFfmpegArgs(s)
	if !slices.Contains(args, "libx264") {
		t.Fatalf("expected libx264 in ffmpeg args: %v", args)
	}
	if !slices.Contains(args, "copy") {
		t.Fatalf("expected audio copy in ffmpeg args: %v", args)
	}
	if !slices.Contains(args, "-noaccurate_seek") {
		t.Fatalf("expected -noaccurate_seek when seeking with audio copy: %v", args)
	}
	if !slices.Contains(args, "-copyts") {
		t.Fatalf("expected -copyts when seeking with -noaccurate_seek: %v", args)
	}

	// Copy video + transcode audio with seek -> must include -noaccurate_seek and aresample=async=1
	audioOnlyPlan := ResolveTranscodePlan("AVC", "DTS", 6, "/movies/test.mkv", &Capabilities{
		VideoCodecs:        []string{"h264"},
		AudioCodecs:        []string{"aac"},
		AudioChannelCodecs: map[string]int{"aac": 2},
	})
	s2 := &Session{
		FilePath:     "/movies/test.mkv",
		AudioIndex:   0,
		StartSeconds: 120,
		Dir:          "/tmp/test-hls-2",
		Plan:         audioOnlyPlan,
	}
	args2 := buildFfmpegArgs(s2)
	if !slices.Contains(args2, "-noaccurate_seek") {
		t.Fatalf("expected -noaccurate_seek for copy-video + transcode-audio seek: %v", args2)
	}
	if !slices.Contains(args2, "aresample=async=1") {
		t.Fatalf("expected aresample=async=1 for audio transcode: %v", args2)
	}
}

func TestTranscodeCodecHelpersAndProfileKey(t *testing.T) {
	p := TranscodePlan{
		VideoCopy:        false,
		TargetVideoCodec: "h264",
		AudioCopy:        false,
		TargetAudioCodec: "aac",
		TargetAudioCh:    2,
	}
	if key := p.ProfileKey(); key != "vh264_aaac_ch2" {
		t.Fatalf("unexpected ProfileKey: %q", key)
	}

	for _, tc := range []struct{ in, want string }{
		{"H.265", "hevc"},
		{"HEVC", "hevc"},
		{"VP9", "vp9"},
		{"AV1", "av1"},
		{"AVC", "h264"},
	} {
		if got := NormalizeVideoCodec(tc.in); got != tc.want {
			t.Fatalf("NormalizeVideoCodec(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	for _, tc := range []struct{ in, want string }{
		{"E-AC-3", "eac3"},
		{"AC-3", "ac3"},
		{"TrueHD", "truehd"},
		{"DTS-HD MA", "dts"},
		{"Opus", "opus"},
		{"FLAC", "flac"},
		{"MPEG Audio", "mp3"},
	} {
		if got := NormalizeAudioCodec(tc.in); got != tc.want {
			t.Fatalf("NormalizeAudioCodec(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	caps := &Capabilities{
		VideoCodecs:        []string{"h264", "hevc"},
		AudioCodecs:        []string{"aac", "eac3"},
		AudioChannelCodecs: map[string]int{"eac3": 6},
		MaxAudioChannels:   6,
	}
	if got := maxChannelsForCodec(caps, "eac3"); got != 6 {
		t.Fatalf("expected 6 channels for eac3, got %d", got)
	}
	if got := maxChannelsForCodec(caps, "aac"); got != 6 {
		t.Fatalf("expected fallback MaxAudioChannels 6 for aac, got %d", got)
	}
	if got := maxChannelsForCodec(nil, "aac"); got != 6 {
		t.Fatalf("expected 6 for nil caps, got %d", got)
	}
}
