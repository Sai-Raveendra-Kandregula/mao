package mediainfo

import (
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

// RawMediaInfoOutput represents the JSON structure produced by `mediainfo --Output=JSON`
type RawMediaInfoOutput struct {
	Media struct {
		Ref   string                   `json:"@ref"`
		Track []map[string]interface{} `json:"track"`
	} `json:"media"`
}

// InfoSummary contains normalized, high-level stream metadata for display and indexing
type InfoSummary struct {
	VideoCodec      string `json:"video_codec"`
	Resolution      string `json:"resolution"`
	ResolutionLabel string `json:"resolution_label"`
	HDRFormat       string `json:"hdr_format"`
	AudioCodec      string `json:"audio_codec"`
	AudioChannels   string `json:"audio_channels"`
	DurationSeconds int    `json:"duration_seconds"`
	Container       string `json:"container"`
	OverallBitRate  string `json:"overall_bitrate"`
	RawJSON         string `json:"raw_json"`
}

// Inspector executes mediainfo on a media file
type Inspector struct {
	binPath string
}

func NewInspector() *Inspector {
	bin, err := exec.LookPath("mediainfo")
	if err != nil {
		bin = "mediainfo"
	}
	return &Inspector{binPath: bin}
}

// Inspect runs mediainfo --Output=JSON on the given file path and returns a structured summary
func (ins *Inspector) Inspect(ctx context.Context, filePath string) (*InfoSummary, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, ins.binPath, "--Output=JSON", filePath)
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("mediainfo command failed on %s: %w", filePath, err)
	}

	var raw RawMediaInfoOutput
	if err := json.Unmarshal(out, &raw); err != nil {
		return nil, fmt.Errorf("failed to parse mediainfo JSON: %w", err)
	}

	summary := &InfoSummary{
		RawJSON: string(out),
	}

	for _, track := range raw.Media.Track {
		trackType, _ := track["@type"].(string)

		switch trackType {
		case "General":
			if fmtStr, ok := track["Format"].(string); ok {
				summary.Container = fmtStr
			}
			if durStr, ok := track["Duration"].(string); ok {
				if durFloat, err := strconv.ParseFloat(durStr, 64); err == nil {
					summary.DurationSeconds = int(durFloat)
				}
			}
			if ob, ok := track["OverallBitRate"].(string); ok {
				summary.OverallBitRate = ob
			}

		case "Video":
			if summary.VideoCodec == "" {
				if fmtStr, ok := track["Format"].(string); ok {
					summary.VideoCodec = fmtStr
				}
			}

			wStr, _ := track["Width"].(string)
			hStr, _ := track["Height"].(string)
			if wStr != "" && hStr != "" {
				summary.Resolution = fmt.Sprintf("%sx%s", wStr, hStr)
				w, _ := strconv.Atoi(wStr)
				h, _ := strconv.Atoi(hStr)
				summary.ResolutionLabel = getResolutionLabel(w, h)
			}

			// HDR detection
			var hdrParts []string
			if hdrFmt, ok := track["HDR_Format"].(string); ok && hdrFmt != "" {
				hdrParts = append(hdrParts, hdrFmt)
			}
			if hdrCompat, ok := track["HDR_Format_Compatibility"].(string); ok && hdrCompat != "" {
				if !contains(hdrParts, hdrCompat) {
					hdrParts = append(hdrParts, hdrCompat)
				}
			}
			if len(hdrParts) > 0 {
				summary.HDRFormat = strings.Join(hdrParts, " / ")
			} else {
				summary.HDRFormat = "SDR"
			}

		case "Audio":
			if summary.AudioCodec == "" {
				if fmtStr, ok := track["Format"].(string); ok {
					commercial, _ := track["Format_Commercial_IfAny"].(string)
					if commercial != "" {
						summary.AudioCodec = commercial
					} else {
						summary.AudioCodec = fmtStr
					}
				}
				if chStr, ok := track["Channels"].(string); ok {
					summary.AudioChannels = FormatChannels(chStr)
				}
			}
		}
	}

	return summary, nil
}

func getResolutionLabel(w, h int) string {
	if w >= 3800 || h >= 2100 {
		return "4K UHD"
	}
	if w >= 1900 || h >= 1000 {
		return "1080p"
	}
	if w >= 1200 || h >= 700 {
		return "720p"
	}
	if w > 0 || h > 0 {
		return "SD"
	}
	return ""
}

func FormatChannels(ch string) string {
	switch ch {
	case "8":
		return "7.1"
	case "6":
		return "5.1"
	case "2":
		return "2.0"
	case "1":
		return "1.0"
	default:
		return ch
	}
}

func contains(slice []string, val string) bool {
	for _, item := range slice {
		if strings.EqualFold(item, val) {
			return true
		}
	}
	return false
}
