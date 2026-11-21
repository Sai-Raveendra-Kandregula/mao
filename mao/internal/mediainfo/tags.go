package mediainfo

import (
	"encoding/json"
	"strings"

	"mao/internal/db"
)

var orderedTagPriority = []string{
	// Resolution
	"4K UHD",
	"1080p",
	"720p",

	// HDR Technologies
	"Dolby Vision",
	"HDR10+",
	"HDR10",
	"HLG",
	"HDR",

	// Audio Technologies (exactly one codec per audio track)
	"TrueHD Atmos",
	"DD+ Atmos",
	"Atmos",
	"TrueHD",
	"DTS:X",
	"DTS-HD MA",
	"DTS-HD",
	"DTS",
	"DD+",
	"DD",
	"FLAC",
	"AAC",
	"PCM",
	"Opus",

	// Channel Layouts
	"7.1",
	"5.1",

	// Subtitles / Accessibility
	"CC",
	"SDH",
}

// DeriveDisplayTags inspects matched media files and extracts a clean, ordered, deduplicated list of displayable tags.
// Each audio track contributes at most ONE codec tag (its highest, most specific representation).
func DeriveDisplayTags(files []db.MediaFile) []string {
	if len(files) == 0 {
		return []string{}
	}

	foundTags := make(map[string]bool)

	for _, file := range files {
		// 1. Resolution
		switch file.ResolutionLabel {
		case "4K UHD":
			foundTags["4K UHD"] = true
		case "1080p":
			foundTags["1080p"] = true
		case "720p":
			foundTags["720p"] = true
		}

		// 2. HDR Formats
		hdrLower := strings.ToLower(file.HDRFormat)
		if strings.Contains(hdrLower, "dolby vision") || strings.Contains(hdrLower, "dovi") {
			foundTags["Dolby Vision"] = true
		}
		if strings.Contains(hdrLower, "hdr10+") || strings.Contains(hdrLower, "smpte st 2094") {
			foundTags["HDR10+"] = true
		}
		hdrWithoutPlus := strings.ReplaceAll(hdrLower, "hdr10+", "")
		if strings.Contains(hdrWithoutPlus, "hdr10") || strings.Contains(hdrLower, "smpte st 2086") {
			foundTags["HDR10"] = true
		} else if strings.Contains(hdrLower, "hdr") && !foundTags["HDR10"] && !foundTags["HDR10+"] {
			foundTags["HDR"] = true
		}

		// 3. Audio & Subtitle Tracks
		if file.MediaInfoJSON != "" {
			inspectAudioTracksFromJSON(file.MediaInfoJSON, foundTags)
			inspectSubtitleTracksFromJSON(file.MediaInfoJSON, foundTags)
		} else {
			// Fallback if raw JSON is absent
			codecTag := resolveCodecString(file.AudioCodec)
			if codecTag != "" {
				foundTags[codecTag] = true
			}
			if file.AudioChannels == "7.1" {
				foundTags["7.1"] = true
			} else if file.AudioChannels == "5.1" {
				foundTags["5.1"] = true
			}
		}
	}

	// Produce ordered slice
	var result []string
	for _, tag := range orderedTagPriority {
		if foundTags[tag] {
			result = append(result, tag)
		}
	}

	return result
}

func inspectAudioTracksFromJSON(rawJSON string, foundTags map[string]bool) {
	var raw RawMediaInfoOutput
	if err := json.Unmarshal([]byte(rawJSON), &raw); err != nil {
		return
	}

	for _, track := range raw.Media.Track {
		trackType, _ := track["@type"].(string)
		if trackType != "Audio" {
			continue
		}

		// Skip commentary and audio description tracks to prevent cluttering primary feature tags
		title, _ := track["Title"].(string)
		titleLower := strings.ToLower(title)
		if strings.Contains(titleLower, "commentary") || strings.Contains(titleLower, "description") {
			continue
		}

		// Resolve exactly ONE codec tag for this audio track
		codecTag := ResolveAudioTrackCodec(track)
		if codecTag != "" {
			foundTags[codecTag] = true
		}

		// Channel layout for this track
		channels, _ := track["Channels"].(string)
		if channels == "8" {
			foundTags["7.1"] = true
		} else if channels == "6" {
			foundTags["5.1"] = true
		}
	}
}

func inspectSubtitleTracksFromJSON(rawJSON string, foundTags map[string]bool) {
	var raw RawMediaInfoOutput
	if err := json.Unmarshal([]byte(rawJSON), &raw); err != nil {
		return
	}

	for _, track := range raw.Media.Track {
		trackType, _ := track["@type"].(string)
		if trackType != "Text" && trackType != "Subtitle" {
			continue
		}

		// Any subtitle track present triggers "CC"
		foundTags["CC"] = true

		// Check if it is an SDH track
		title, _ := track["Title"].(string)
		titleLower := strings.ToLower(title)
		if strings.Contains(titleLower, "sdh") || strings.Contains(titleLower, "hearing") || strings.Contains(titleLower, "(cc)") || strings.Contains(titleLower, "[cc]") {
			foundTags["SDH"] = true
		}
	}
}

// ResolveAudioTrackCodec determines the single highest-tier codec tag for a specific audio track
// strictly using technical stream headers (Format, Format_Commercial_IfAny, Format_Profile, Format_AdditionalFeatures, CodecID)
// without falling prey to release names or arbitrary text in track titles.
func ResolveAudioTrackCodec(track map[string]interface{}) string {
	format, _ := track["Format"].(string)
	comm, _ := track["Format_Commercial_IfAny"].(string)
	profile, _ := track["Format_Profile"].(string)
	features, _ := track["Format_AdditionalFeatures"].(string)
	codecID, _ := track["CodecID"].(string)

	tech := strings.ToLower(format + " " + comm + " " + profile + " " + features + " " + codecID)

	// 1. Dolby Atmos: "TrueHD Atmos", "DD+ Atmos", or "Atmos"
	if strings.Contains(tech, "atmos") || strings.Contains(tech, "joc") || strings.Contains(features, "16-ch") {
		if strings.Contains(tech, "truehd") || strings.Contains(tech, "mlp") {
			return "TrueHD Atmos"
		}
		if strings.Contains(tech, "e-ac-3") || strings.Contains(tech, "eac3") || strings.Contains(tech, "digital plus") || strings.Contains(tech, "dd+") {
			return "DD+ Atmos"
		}
		return "Atmos"
	}

	// 2. Pure Dolby TrueHD (without Atmos)
	if strings.Contains(tech, "truehd") || strings.Contains(tech, "mlp") {
		return "TrueHD"
	}

	// 3. DTS family (strictly one codec per track):
	// DTS:X > DTS-HD MA > DTS-HD (High Resolution Audio) > DTS core
	if strings.Contains(tech, "dts:x") || strings.Contains(tech, "dts-x") || strings.Contains(tech, "xll x") {
		return "DTS:X"
	}
	if strings.Contains(tech, "master audio") || strings.Contains(tech, "dts-hd ma") || strings.Contains(tech, "xll") || strings.Contains(profile, "MA") {
		return "DTS-HD MA"
	}
	if strings.Contains(tech, "dts-hd") || strings.Contains(tech, "hra") || strings.Contains(tech, "high resolution") {
		return "DTS-HD"
	}
	if strings.Contains(tech, "dts") {
		return "DTS"
	}

	// 4. Dolby Digital family (strictly one codec per track):
	// DD+ (E-AC-3) > DD (AC-3)
	if strings.Contains(tech, "e-ac-3") || strings.Contains(tech, "eac3") || strings.Contains(tech, "digital plus") {
		return "DD+"
	}
	if strings.Contains(tech, "ac-3") || strings.Contains(tech, "ac3") || strings.Contains(tech, "dolby digital") {
		return "DD"
	}

	// 5. Other audio codecs
	if strings.Contains(tech, "flac") {
		return "FLAC"
	}
	if strings.Contains(tech, "aac") {
		return "AAC"
	}
	if strings.Contains(tech, "pcm") {
		return "PCM"
	}
	if strings.Contains(tech, "opus") {
		return "Opus"
	}

	return ""
}

func resolveCodecString(audioCodec string) string {
	combined := strings.ToLower(audioCodec)

	if strings.Contains(combined, "atmos") {
		if strings.Contains(combined, "truehd") || strings.Contains(combined, "mlp") {
			return "TrueHD Atmos"
		}
		if strings.Contains(combined, "digital plus") || strings.Contains(combined, "dd+") || strings.Contains(combined, "e-ac-3") {
			return "DD+ Atmos"
		}
		return "Atmos"
	}
	if strings.Contains(combined, "truehd") || strings.Contains(combined, "mlp") {
		return "TrueHD"
	}
	if strings.Contains(combined, "dts:x") || strings.Contains(combined, "dts-x") {
		return "DTS:X"
	}
	if strings.Contains(combined, "master audio") || strings.Contains(combined, "dts-hd ma") {
		return "DTS-HD MA"
	}
	if strings.Contains(combined, "dts-hd") || strings.Contains(combined, "hra") || strings.Contains(combined, "high resolution") {
		return "DTS-HD"
	}
	if strings.Contains(combined, "dts") {
		return "DTS"
	}
	if strings.Contains(combined, "e-ac-3") || strings.Contains(combined, "eac3") || strings.Contains(combined, "digital plus") || strings.Contains(combined, "dd+") {
		return "DD+"
	}
	if strings.Contains(combined, "ac-3") || strings.Contains(combined, "ac3") || strings.Contains(combined, "dolby digital") || strings.Contains(combined, "dd") {
		return "DD"
	}
	if strings.Contains(combined, "flac") {
		return "FLAC"
	}
	if strings.Contains(combined, "aac") {
		return "AAC"
	}
	if strings.Contains(combined, "pcm") {
		return "PCM"
	}
	if strings.Contains(combined, "opus") {
		return "Opus"
	}
	return ""
}
