package scanner

import (
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

type ParsedMedia struct {
	Title string `json:"title"`
	Year  *int   `json:"year,omitempty"`
}

var (
	// Matches common release tags, resolutions, audio codecs, and encoders
	releaseTagRegex = regexp.MustCompile(`(?i)\b(2160p|1080p|1080i|720p|576p|480p|bluray|blu-ray|uhd|remux|hevc|x264|x265|h264|h265|avc|10bit|8bit|hdr10\+|hdr10|hdr|dv|dovi|dolby[\s\.-]?vision|dts-hd|dts-x|dts|truehd|atmos|ddp5\.1|dd5\.1|ac3|aac|flac|imax|web-dl|webrip|web|hdtv|sdr|proper|repack|extended|unrated|directors[\s\.-]?cut)\b`)
	// Matches release group suffixes like -FGT, -FraMeSToR, -SWTYBLZ
	releaseGroupRegex = regexp.MustCompile(`-[A-Za-z0-9_]+$`)
	// Matches 4-digit years between 1900 and 2099
	yearRegex = regexp.MustCompile(`\b(19\d{2}|20\d{2})\b`)
	// Brackets and parentheses
	bracketRegex = regexp.MustCompile(`[\[\]\(\)]`)
	// Multiple spaces
	spaceRegex = regexp.MustCompile(`\s+`)
)

var genericNames = map[string]bool{
	"movie":   true,
	"video":   true,
	"film":    true,
	"cd1":     true,
	"cd2":     true,
	"part1":   true,
	"part2":   true,
	"sample":  true,
	"feature": true,
	"main":    true,
}

// ParseFileName extracts candidate title and year from a file path or directory
func ParseFileName(filePath string) ParsedMedia {
	baseName := strings.TrimSuffix(filepath.Base(filePath), filepath.Ext(filePath))

	// If file baseName is generic, use parent folder name
	cleanBase := strings.ToLower(strings.TrimSpace(baseName))
	if genericNames[cleanBase] || len(cleanBase) <= 2 {
		parentDir := filepath.Base(filepath.Dir(filePath))
		if parentDir != "" && parentDir != "." && parentDir != "/" {
			baseName = parentDir
		}
	}

	return parseString(baseName)
}

func parseString(input string) ParsedMedia {
	working := input

	// Look for year first
	var detectedYear *int
	matches := yearRegex.FindAllStringIndex(working, -1)
	if len(matches) > 0 {
		// Use the first plausible year match
		match := matches[0]
		yearStr := working[match[0]:match[1]]
		if y, err := strconv.Atoi(yearStr); err == nil && y >= 1900 && y <= 2100 {
			detectedYear = &y
			// Usually everything before the year is the title
			titlePart := working[:match[0]]
			if strings.TrimSpace(titlePart) != "" {
				working = titlePart
			}
		}
	}

	// Remove release tags
	cleaned := releaseTagRegex.ReplaceAllString(working, " ")
	cleaned = releaseGroupRegex.ReplaceAllString(cleaned, " ")

	// Replace separators with spaces
	cleaned = strings.ReplaceAll(cleaned, ".", " ")
	cleaned = strings.ReplaceAll(cleaned, "_", " ")
	cleaned = bracketRegex.ReplaceAllString(cleaned, " ")
	cleaned = spaceRegex.ReplaceAllString(cleaned, " ")
	cleaned = strings.TrimSpace(cleaned)

	// Clean trailing dashes or punctuation
	cleaned = strings.Trim(cleaned, "-:., ")

	return ParsedMedia{
		Title: cleaned,
		Year:  detectedYear,
	}
}

// NormalizeTitle prepares a title for comparison by lowercasing and stripping punctuation
func NormalizeTitle(s string) string {
	var sb strings.Builder
	for _, r := range strings.ToLower(s) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			sb.WriteRune(r)
		}
	}
	return sb.String()
}
