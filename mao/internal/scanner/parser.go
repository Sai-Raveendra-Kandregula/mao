package scanner

import (
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

type ParsedMedia struct {
	Title     string   `json:"title"`
	AltTitles []string `json:"alt_titles,omitempty"`
	Year      *int     `json:"year,omitempty"`
	Season    *int     `json:"season,omitempty"`
	Episode   *int     `json:"episode,omitempty"`
}

var (
	// Matches common release tags, resolutions, audio codecs, and encoders
	releaseTagRegex = regexp.MustCompile(`(?i)\b(2160p|1080p|1080i|720p|576p|480p|bluray|blu-ray|bdrip|brrip|dvdrip|uhd|remux|hevc|x264|x265|h264|h265|avc|10[\s\.-]?bits?|8[\s\.-]?bits?|hdr10\+|hdr10|hdr|dv|dovi|dolby[\s\.-]?vision|dts-hd|dts-x|dts|truehd|atmos|ddp5\.1|dd5\.1|ac3|aac|flac|dual[\s\.-]?audio|imax|web-dl|webrip|web|hdtv|sdr|proper|repack|extended|unrated|directors[\s\.-]?cut)\b`)
	// Matches release group suffixes like -FGT, -FraMeSToR, -SWTYBLZ
	releaseGroupRegex = regexp.MustCompile(`-[A-Za-z0-9_]+$`)
	// Matches 4-digit years between 1900 and 2099
	yearRegex = regexp.MustCompile(`\b(19\d{2}|20\d{2})\b`)
	// Strip square brackets and their contents (e.g. [SubsPlease], [1080p], [tmdbid-123])
	squareBracketContentRegex = regexp.MustCompile(`\[[^\]]*\]`)
	// Brackets and parentheses
	bracketRegex = regexp.MustCompile(`[\[\]\(\)]`)
	// Multiple spaces
	spaceRegex = regexp.MustCompile(`\s+`)
	// TV episode patterns: S01E02, 1x02, E03, Episode 02, or leading "06 - Title" inside Season folder
	sxxExxRegex         = regexp.MustCompile(`(?i)(?:^|[\s\._\-\[\(])S(\d{1,2})[\s\._-]?E(\d{1,3})(?:$|[\s\._\-\]\)])`)
	xEpRegex            = regexp.MustCompile(`(?i)(?:^|[\s\._\-\[\(])(\d{1,2})x(\d{1,3})(?:$|[\s\._\-\]\)])`)
	episodeOnlyRegex    = regexp.MustCompile(`(?i)(?:^|[\s\._\-\[\(])(?:episode|ep|e)[\s\._-]*(\d{1,3})(?:$|[\s\._\-\]\)])`)
	leadingEpisodeRegex = regexp.MustCompile(`^(\d{1,3})(?:[\s\._-]+|$)`)
	seasonDirRegex      = regexp.MustCompile(`(?i)^(?:season|s)[\s\._-]*(\d{1,2})\b`)
	tvSeasonPartRegex   = regexp.MustCompile(`(?i)\b(?:S\d{1,2}(?:P\d{1,2})?|Season[\s\._-]*\d{1,2}(?:[\s\._-]*Part[\s\._-]*\d{1,2})?)\b`)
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
	working := squareBracketContentRegex.ReplaceAllString(input, " ")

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

// ParseTVFileName extracts show title, optional year, season, and episode from a TV file path.
func ParseTVFileName(filePath string) ParsedMedia {
	baseName := strings.TrimSuffix(filepath.Base(filePath), filepath.Ext(filePath))
	parentDir := filepath.Base(filepath.Dir(filePath))
	grandParentDir := filepath.Base(filepath.Dir(filepath.Dir(filePath)))

	var season, episode *int
	titleSource := ""

	if m := sxxExxRegex.FindStringSubmatchIndex(baseName); m != nil {
		if s, err := strconv.Atoi(baseName[m[2]:m[3]]); err == nil {
			season = &s
		}
		if e, err := strconv.Atoi(baseName[m[4]:m[5]]); err == nil {
			episode = &e
		}
		titleSource = strings.TrimSpace(baseName[:m[0]])
	} else if m := xEpRegex.FindStringSubmatchIndex(baseName); m != nil {
		if s, err := strconv.Atoi(baseName[m[2]:m[3]]); err == nil {
			season = &s
		}
		if e, err := strconv.Atoi(baseName[m[4]:m[5]]); err == nil {
			episode = &e
		}
		titleSource = strings.TrimSpace(baseName[:m[0]])
	} else if m := episodeOnlyRegex.FindStringSubmatchIndex(baseName); m != nil {
		if e, err := strconv.Atoi(baseName[m[2]:m[3]]); err == nil {
			episode = &e
		}
		titleSource = strings.TrimSpace(baseName[:m[0]])
	}

	// Check parent folder for season number (e.g. "Season 01" or "Season 02 (2023)")
	var showDir string
	if sm := seasonDirRegex.FindStringSubmatch(strings.TrimSpace(parentDir)); sm != nil {
		if season == nil {
			if s, err := strconv.Atoi(sm[1]); err == nil {
				season = &s
			}
		}
		if episode == nil {
			if lm := leadingEpisodeRegex.FindStringSubmatch(strings.TrimSpace(baseName)); lm != nil {
				if e, err := strconv.Atoi(lm[1]); err == nil {
					episode = &e
				}
			}
		}
		if grandParentDir != "" && grandParentDir != "." && grandParentDir != "/" {
			showDir = grandParentDir
		}
	} else if parentDir != "" && parentDir != "." && parentDir != "/" {
		showDir = parentDir
	}

	var parsed ParsedMedia
	if titleSource != "" {
		parsed = parseString(tvSeasonPartRegex.ReplaceAllString(titleSource, " "))
	}
	if parsed.Title == "" && showDir != "" {
		parsed = parseString(tvSeasonPartRegex.ReplaceAllString(showDir, " "))
	} else if parsed.Year == nil && showDir != "" {
		dirParsed := parseString(tvSeasonPartRegex.ReplaceAllString(showDir, " "))
		if dirParsed.Year != nil && NormalizeTitle(dirParsed.Title) == NormalizeTitle(parsed.Title) {
			parsed.Year = dirParsed.Year
		}
	}

	// Collect ancestor folder names (up to 2 levels above file's parent) as fallback show titles
	if grandParentDir != "" && grandParentDir != "." && grandParentDir != "/" {
		gpParsed := parseString(tvSeasonPartRegex.ReplaceAllString(grandParentDir, " "))
		if gpParsed.Title != "" && NormalizeTitle(gpParsed.Title) != NormalizeTitle(parsed.Title) {
			parsed.AltTitles = append(parsed.AltTitles, gpParsed.Title)
		}
	}
	parsed.Season = season
	parsed.Episode = episode
	return parsed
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
