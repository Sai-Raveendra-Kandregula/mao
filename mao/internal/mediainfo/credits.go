package mediainfo

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var (
	reBlackStart   = regexp.MustCompile(`black_start:([0-9]+(?:\.[0-9]+)?)`)
	reSilenceStart = regexp.MustCompile(`silence_start:\s*([0-9]+(?:\.[0-9]+)?)`)
)

// DetectIntroFromChapters inspects embedded chapter markers for an opening/intro chapter.
// Unlike end credits, an intro segment requires a valid end timestamp so playback can skip past it.
func DetectIntroFromChapters(chapters []Chapter, durationSeconds int) (float64, *float64, bool) {
	if len(chapters) == 0 {
		return 0, nil, false
	}

	maxStart := math.Inf(1)
	if durationSeconds > 0 {
		maxStart = float64(durationSeconds) * 0.45
	}

	for _, ch := range chapters {
		title := strings.ToLower(strings.TrimSpace(ch.Title))
		if title == "" {
			continue
		}
		if strings.Contains(title, "credit") ||
			strings.Contains(title, "outro") ||
			strings.Contains(title, "end title") {
			continue
		}
		isIntroTitle := strings.Contains(title, "intro") ||
			strings.Contains(title, "opening") ||
			strings.Contains(title, "main title") ||
			strings.Contains(title, "title sequence") ||
			strings.Contains(title, "theme")
		if !isIntroTitle {
			continue
		}
		if ch.StartSeconds < 0 || ch.StartSeconds > maxStart {
			continue
		}
		if ch.EndSeconds <= ch.StartSeconds+3 {
			continue
		}
		if ch.EndSeconds-ch.StartSeconds > 300 {
			continue
		}
		v := ch.EndSeconds
		return ch.StartSeconds, &v, true
	}
	return 0, nil, false
}

// DetectCreditsFromChapters inspects embedded chapter markers for an end-credits chapter.
// When the chapter runs to the end of the file, endSec is returned as nil.
func DetectCreditsFromChapters(chapters []Chapter, durationSeconds int) (float64, *float64, bool) {
	if len(chapters) == 0 {
		return 0, nil, false
	}

	minStart := 0.0
	if durationSeconds > 0 {
		minStart = float64(durationSeconds) * 0.55
	}

	for _, ch := range chapters {
		title := strings.ToLower(strings.TrimSpace(ch.Title))
		if title == "" {
			continue
		}
		if strings.Contains(title, "opening") ||
			strings.Contains(title, "intro") ||
			strings.Contains(title, "recap") ||
			strings.Contains(title, "post-credit") ||
			strings.Contains(title, "post credit") ||
			strings.Contains(title, "mid-credit") ||
			strings.Contains(title, "mid credit") ||
			strings.Contains(title, "after credit") {
			continue
		}
		isCreditsTitle := strings.Contains(title, "credit") ||
			strings.Contains(title, "outro") ||
			strings.Contains(title, "end title")
		if !isCreditsTitle {
			continue
		}
		if ch.StartSeconds < minStart {
			continue
		}
		if durationSeconds > 0 && ch.StartSeconds >= float64(durationSeconds)-3 {
			continue
		}

		var endSec *float64
		if ch.EndSeconds > ch.StartSeconds && (durationSeconds <= 0 || ch.EndSeconds < float64(durationSeconds)-5) {
			v := ch.EndSeconds
			endSec = &v
		}
		return ch.StartSeconds, endSec, true
	}
	return 0, nil, false
}

type theIntroDBSegment struct {
	StartMS *float64 `json:"start_ms"`
	EndMS   *float64 `json:"end_ms"`
}

type theIntroDBResponse struct {
	Intro   []theIntroDBSegment `json:"intro"`
	Credits []theIntroDBSegment `json:"credits"`
	Recap   []theIntroDBSegment `json:"recap"`
	Preview []theIntroDBSegment `json:"preview"`
}

// DetectedSegment represents a detected skip/chapter segment returned by TheIntroDB or chapters.
type DetectedSegment struct {
	Type         string
	StartSeconds *float64
	EndSeconds   *float64
}

// FetchTheIntroDBSegments queries TheIntroDB v4 by TMDB ID (plus optional season/episode for TV)
// and duration_ms, returning all validated skip segments (intro, recap, preview, credits).
func FetchTheIntroDBSegments(ctx context.Context, client *http.Client, tmdbID int, durationSeconds int, season, episode *int) ([]DetectedSegment, bool) {
	if tmdbID <= 0 {
		return nil, false
	}
	if client == nil {
		client = &http.Client{Timeout: 2500 * time.Millisecond}
	}

	reqCtx, cancel := context.WithTimeout(ctx, 2500*time.Millisecond)
	defer cancel()

	url := fmt.Sprintf("https://api.theintrodb.org/v4/media?tmdb_id=%d", tmdbID)
	if season != nil && episode != nil {
		url = fmt.Sprintf("%s&season=%d&episode=%d", url, *season, *episode)
	}
	if durationSeconds > 0 {
		url = fmt.Sprintf("%s&duration_ms=%d", url, durationSeconds*1000)
	}
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, url, nil)
	if err != nil {
		return nil, false
	}
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, false
	}

	var parsed theIntroDBResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, false
	}

	var segments []DetectedSegment

	// Parse intro, recap, and preview segments, preserving nil start_ms and nil end_ms as-is.
	pickSegment := func(segType string, items []theIntroDBSegment) {
		for _, seg := range items {
			if seg.StartMS == nil && seg.EndMS == nil {
				continue
			}
			var startSec *float64
			if seg.StartMS != nil {
				if *seg.StartMS < 0 {
					continue
				}
				v := *seg.StartMS / 1000.0
				if durationSeconds > 0 && v >= float64(durationSeconds)-3 {
					continue
				}
				startSec = &v
			}
			var endSec *float64
			if seg.EndMS != nil {
				v := *seg.EndMS / 1000.0
				if startSec != nil && v <= *startSec {
					continue
				}
				if durationSeconds > 0 && v > float64(durationSeconds)+15 {
					continue
				}
				endSec = &v
			}
			segments = append(segments, DetectedSegment{
				Type:         segType,
				StartSeconds: startSec,
				EndSeconds:   endSec,
			})
			break
		}
	}

	pickSegment("intro", parsed.Intro)
	pickSegment("recap", parsed.Recap)
	pickSegment("preview", parsed.Preview)

	for _, seg := range parsed.Credits {
		if seg.StartMS == nil || *seg.StartMS <= 0 {
			continue
		}
		startSec := *seg.StartMS / 1000.0
		if durationSeconds > 0 {
			if startSec < float64(durationSeconds)*0.80 || startSec >= float64(durationSeconds)-5 {
				continue
			}
		}
		var endSec *float64
		if seg.EndMS != nil && *seg.EndMS > *seg.StartMS {
			v := *seg.EndMS / 1000.0
			if durationSeconds > 0 {
				if v > float64(durationSeconds)+15 {
					continue
				}
				// Reject segments that end far before the file ends (e.g. theatrical cut segment on an extended cut).
				maxTailGap := math.Max(300, float64(durationSeconds)*0.08)
				if float64(durationSeconds)-v > maxTailGap {
					continue
				}
			}
			if durationSeconds <= 0 || v < float64(durationSeconds)-5 {
				endSec = &v
			}
		}
		segments = append(segments, DetectedSegment{
			Type:         "credits",
			StartSeconds: &startSec,
			EndSeconds:   endSec,
		})
		break
	}

	return segments, len(segments) > 0
}

// FetchTheIntroDBCredits queries TheIntroDB by TMDB movie ID for end-credits timestamps.
// A nil endSec preserves end_ms=null (meaning credits continue to end of file).
func FetchTheIntroDBCredits(ctx context.Context, client *http.Client, tmdbID int, durationSeconds int) (float64, *float64, bool) {
	segments, ok := FetchTheIntroDBSegments(ctx, client, tmdbID, durationSeconds, nil, nil)
	if !ok {
		return 0, nil, false
	}
	for _, seg := range segments {
		if seg.Type == "credits" {
			start := 0.0
			if seg.StartSeconds != nil {
				start = *seg.StartSeconds
			}
			return start, seg.EndSeconds, true
		}
	}
	return 0, nil, false
}

// ParseFFmpegTailCredits parses blackdetect and silencedetect timestamps from ffmpeg stderr output
// recorded after seeking to seekStart seconds.
func ParseFFmpegTailCredits(stderr string, seekStart float64, durationSeconds int) (float64, *float64, bool) {
	if durationSeconds <= 30 {
		return 0, nil, false
	}

	minValid := float64(durationSeconds) * 0.80
	maxValid := float64(durationSeconds) - 10.0

	for _, m := range reBlackStart.FindAllStringSubmatch(stderr, -1) {
		rel, err := strconv.ParseFloat(m[1], 64)
		if err != nil {
			continue
		}
		abs := seekStart + rel
		if abs >= minValid && abs <= maxValid {
			return abs, nil, true
		}
	}

	for _, m := range reSilenceStart.FindAllStringSubmatch(stderr, -1) {
		rel, err := strconv.ParseFloat(m[1], 64)
		if err != nil {
			continue
		}
		abs := seekStart + rel
		if abs >= minValid && abs <= maxValid {
			return abs, nil, true
		}
	}

	return 0, nil, false
}

// DetectCreditsWithFFmpeg scans the tail of filePath with ffmpeg blackdetect/silencedetect
// to estimate where end credits begin.
func DetectCreditsWithFFmpeg(ctx context.Context, filePath string, durationSeconds int) (float64, *float64, bool) {
	if filePath == "" || durationSeconds < 120 {
		return 0, nil, false
	}

	seekStart := math.Max(float64(durationSeconds)*0.82, float64(durationSeconds)-600)
	scanCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()

	cmd := exec.CommandContext(
		scanCtx,
		"ffmpeg",
		"-hide_banner",
		"-nostdin",
		"-ss", fmt.Sprintf("%.2f", seekStart),
		"-i", filePath,
		"-map", "0:v:0",
		"-map", "0:a:0?",
		"-vf", "blackdetect=d=0.4:pix_th=0.10",
		"-af", "silencedetect=n=-35dB:d=1.5",
		"-f", "null",
		"-",
	)
	out, _ := cmd.CombinedOutput()
	return ParseFFmpegTailCredits(string(out), seekStart, durationSeconds)
}
