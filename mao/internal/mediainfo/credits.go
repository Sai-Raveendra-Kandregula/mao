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
	Credits []theIntroDBSegment `json:"credits"`
}

// FetchTheIntroDBCredits queries TheIntroDB by TMDB movie ID for end-credits timestamps.
// A nil endSec preserves end_ms=null (meaning credits continue to end of file).
func FetchTheIntroDBCredits(ctx context.Context, client *http.Client, tmdbID int, durationSeconds int) (float64, *float64, bool) {
	if tmdbID <= 0 {
		return 0, nil, false
	}
	if client == nil {
		client = &http.Client{Timeout: 2500 * time.Millisecond}
	}

	reqCtx, cancel := context.WithTimeout(ctx, 2500*time.Millisecond)
	defer cancel()

	url := fmt.Sprintf("https://api.theintrodb.org/v4/media?tmdb_id=%d", tmdbID)
	if durationSeconds > 0 {
		url = fmt.Sprintf("%s&duration_ms=%d", url, durationSeconds*1000)
	}
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, url, nil)
	if err != nil {
		return 0, nil, false
	}
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, false
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return 0, nil, false
	}

	var parsed theIntroDBResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return 0, nil, false
	}
	if len(parsed.Credits) == 0 {
		return 0, nil, false
	}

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
		return startSec, endSec, true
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
