package stream

import (
	"fmt"
	"slices"
	"strings"
)

// Capabilities describes the video/audio codecs and channel counts supported by a client player.
type Capabilities struct {
	VideoCodecs        []string
	AudioCodecs        []string
	AudioChannelCodecs map[string]int
	MaxAudioChannels   int
}

// TranscodePlan holds the resolved FFmpeg video/audio strategy and HLS container format.
type TranscodePlan struct {
	VideoCopy        bool
	TargetVideoCodec string
	VideoArgs        []string
	AudioCopy        bool
	TargetAudioCodec string
	TargetAudioCh    int
	AudioArgs        []string
	UseFMP4          bool
}

// ProfileKey returns a deterministic short identifier for session IDs.
func (p TranscodePlan) ProfileKey() string {
	v := p.TargetVideoCodec
	if v == "" {
		v = "copy"
	}
	a := p.TargetAudioCodec
	if a == "" {
		a = "copy"
	}
	return fmt.Sprintf("v%s_a%s_ch%d", v, a, p.TargetAudioCh)
}

// NormalizeVideoCodec maps MediaInfo / FFmpeg video codec strings to canonical identifiers.
func NormalizeVideoCodec(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case s == "":
		return ""
	case strings.Contains(s, "hevc") || strings.Contains(s, "h265") || strings.Contains(s, "h.265") || strings.Contains(s, "hvc1") || strings.Contains(s, "hev1"):
		return "hevc"
	case strings.Contains(s, "avc") || strings.Contains(s, "h264") || strings.Contains(s, "h.264") || strings.Contains(s, "x264"):
		return "h264"
	case strings.Contains(s, "vp9") || strings.Contains(s, "vp09"):
		return "vp9"
	case strings.Contains(s, "av1") || strings.Contains(s, "av01"):
		return "av1"
	case strings.Contains(s, "mpeg-4") || strings.Contains(s, "mpeg4") || strings.Contains(s, "mp4v"):
		return "mpeg4"
	case strings.Contains(s, "mpeg-2") || strings.Contains(s, "mpeg2"):
		return "mpeg2"
	case strings.Contains(s, "vc-1") || strings.Contains(s, "vc1"):
		return "vc1"
	default:
		return s
	}
}

// NormalizeAudioCodec maps MediaInfo / FFmpeg audio format strings to canonical identifiers.
func NormalizeAudioCodec(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case s == "":
		return ""
	case strings.Contains(s, "e-ac-3") || strings.Contains(s, "eac3") || strings.Contains(s, "ec-3") || strings.Contains(s, "dd+") || strings.Contains(s, "ddp") || strings.Contains(s, "dolby digital plus"):
		return "eac3"
	case strings.Contains(s, "ac-3") || strings.Contains(s, "ac3") || strings.Contains(s, "dolby digital"):
		return "ac3"
	case strings.Contains(s, "mlp fba") || strings.Contains(s, "truehd") || strings.Contains(s, "mlpa"):
		return "truehd"
	case strings.Contains(s, "dts"):
		return "dts"
	case strings.Contains(s, "aac") || strings.Contains(s, "mp4a"):
		return "aac"
	case strings.Contains(s, "opus"):
		return "opus"
	case strings.Contains(s, "flac"):
		return "flac"
	case strings.Contains(s, "mpeg audio") || strings.Contains(s, "mp3"):
		return "mp3"
	case strings.Contains(s, "vorbis"):
		return "vorbis"
	case strings.Contains(s, "pcm") || strings.Contains(s, "lpcm"):
		return "pcm"
	default:
		return s
	}
}

func containsNormalizedCodec(list []string, target string, normalizer func(string) string) bool {
	for _, item := range list {
		if normalizer(item) == target {
			return true
		}
	}
	return false
}

func maxChannelsForCodec(caps *Capabilities, codec string) int {
	if caps == nil {
		return 6
	}
	for k, v := range caps.AudioChannelCodecs {
		if NormalizeAudioCodec(k) == codec && v > 0 {
			return v
		}
	}
	if caps.MaxAudioChannels > 0 {
		return caps.MaxAudioChannels
	}
	switch codec {
	case "eac3", "ac3", "dts", "truehd":
		return 6
	default:
		return 2
	}
}

func supportsAudioCodec(caps *Capabilities, codec string, requiredChannels int) bool {
	if caps == nil {
		return true
	}
	if !containsNormalizedCodec(caps.AudioCodecs, codec, NormalizeAudioCodec) {
		return false
	}
	if requiredChannels <= 0 {
		return true
	}
	effectiveRequired := requiredChannels
	// DTS-HD 7.1 carries a backwards-compatible 5.1 DTS core that clients can extract directly
	if codec == "dts" && effectiveRequired > 6 {
		effectiveRequired = 6
	}
	return effectiveRequired <= maxChannelsForCodec(caps, codec)
}

func resolveVideoPlan(sourceVideoCodec string, caps *Capabilities) (copyVideo bool, targetCodec string, args []string) {
	src := NormalizeVideoCodec(sourceVideoCodec)
	if caps == nil || len(caps.VideoCodecs) == 0 || src == "" || containsNormalizedCodec(caps.VideoCodecs, src, NormalizeVideoCodec) {
		videoArgs := []string{"-c:v", "copy"}
		if src == "hevc" {
			videoArgs = append(videoArgs, "-tag:v", "hvc1")
		}
		return true, "copy", videoArgs
	}

	// Prefer lightest transcoding load codec supported by client
	lightestOrder := []string{"h264", "hevc", "vp9", "av1"}
	chosen := "h264"
	for _, candidate := range lightestOrder {
		if containsNormalizedCodec(caps.VideoCodecs, candidate, NormalizeVideoCodec) {
			chosen = candidate
			break
		}
	}

	switch chosen {
	case "hevc":
		return false, "hevc", []string{
			"-c:v", "libx265", "-preset", "ultrafast", "-tag:v", "hvc1",
			"-pix_fmt", "yuv420p", "-force_key_frames", "expr:gte(t,n_forced*4)",
		}
	case "vp9":
		return false, "vp9", []string{
			"-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1",
			"-force_key_frames", "expr:gte(t,n_forced*4)",
		}
	case "av1":
		return false, "av1", []string{
			"-c:v", "libsvtav1", "-preset", "12",
			"-force_key_frames", "expr:gte(t,n_forced*4)",
		}
	default:
		return false, "h264", []string{
			"-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency",
			"-pix_fmt", "yuv420p", "-force_key_frames", "expr:gte(t,n_forced*4)",
		}
	}
}

func resolveAudioPlan(sourceAudioCodec string, sourceAudioChannels int, caps *Capabilities) (copyAudio bool, targetCodec string, targetChannels int, args []string) {
	src := NormalizeAudioCodec(sourceAudioCodec)
	if caps == nil || len(caps.AudioCodecs) == 0 || src == "" {
		return true, "copy", sourceAudioChannels, []string{"-c:a", "copy"}
	}

	if supportsAudioCodec(caps, src, sourceAudioChannels) {
		return true, "copy", sourceAudioChannels, []string{"-c:a", "copy"}
	}

	wantMultichannel := sourceAudioChannels > 2
	if wantMultichannel {
		if supportsAudioCodec(caps, "eac3", 6) {
			return false, "eac3", 6, []string{"-c:a", "eac3", "-ac", "6", "-b:a", "384k"}
		}
		if supportsAudioCodec(caps, "ac3", 6) {
			return false, "ac3", 6, []string{"-c:a", "ac3", "-ac", "6", "-b:a", "384k"}
		}
		if supportsAudioCodec(caps, "aac", 6) {
			return false, "aac", 6, []string{"-c:a", "aac", "-ac", "6", "-b:a", "320k"}
		}
	}

	// Stereo fallback: AAC 2.0 first, then lightest supported stereo codec
	if containsNormalizedCodec(caps.AudioCodecs, "aac", NormalizeAudioCodec) {
		return false, "aac", 2, []string{"-c:a", "aac", "-ac", "2", "-b:a", "192k"}
	}
	for _, candidate := range []string{"opus", "eac3", "ac3", "mp3", "flac"} {
		if !containsNormalizedCodec(caps.AudioCodecs, candidate, NormalizeAudioCodec) {
			continue
		}
		switch candidate {
		case "mp3":
			return false, "mp3", 2, []string{"-c:a", "libmp3lame", "-ac", "2", "-b:a", "192k"}
		case "opus":
			return false, "opus", 2, []string{"-c:a", "libopus", "-ac", "2", "-b:a", "128k"}
		case "eac3":
			return false, "eac3", 2, []string{"-c:a", "eac3", "-ac", "2", "-b:a", "192k"}
		case "ac3":
			return false, "ac3", 2, []string{"-c:a", "ac3", "-ac", "2", "-b:a", "192k"}
		case "flac":
			return false, "flac", 2, []string{"-c:a", "flac", "-ac", "2"}
		}
	}

	return false, "aac", 2, []string{"-c:a", "aac", "-ac", "2", "-b:a", "192k"}
}

// ResolveTranscodePlan determines whether video/audio streams can be copied directly
// or must be transcoded based on the client's reported codec capabilities.
func ResolveTranscodePlan(
	sourceVideoCodec string,
	sourceAudioCodec string,
	sourceAudioChannels int,
	filePath string,
	caps *Capabilities,
) TranscodePlan {
	vCopy, vTarget, vArgs := resolveVideoPlan(sourceVideoCodec, caps)
	aCopy, aTarget, aCh, aArgs := resolveAudioPlan(sourceAudioCodec, sourceAudioChannels, caps)

	effectiveVideo := vTarget
	if vCopy {
		effectiveVideo = NormalizeVideoCodec(sourceVideoCodec)
	}
	effectiveAudio := aTarget
	if aCopy {
		effectiveAudio = NormalizeAudioCodec(sourceAudioCodec)
	}

	fmp4VideoCodecs := []string{"hevc", "vp9", "av1"}
	fmp4AudioCodecs := []string{"eac3", "ac3", "opus", "flac", "dts", "truehd"}
	useFMP4 := isMKV(filePath) ||
		slices.Contains(fmp4VideoCodecs, effectiveVideo) ||
		slices.Contains(fmp4AudioCodecs, effectiveAudio)

	return TranscodePlan{
		VideoCopy:        vCopy,
		TargetVideoCodec: vTarget,
		VideoArgs:        vArgs,
		AudioCopy:        aCopy,
		TargetAudioCodec: aTarget,
		TargetAudioCh:    aCh,
		AudioArgs:        aArgs,
		UseFMP4:          useFMP4,
	}
}
