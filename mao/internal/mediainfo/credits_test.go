package mediainfo

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestDetectCreditsFromChapters(t *testing.T) {
	chapters := []Chapter{
		{Index: 0, Title: "Opening Credits", StartSeconds: 0, EndSeconds: 90},
		{Index: 1, Title: "Act I", StartSeconds: 90, EndSeconds: 3000},
		{Index: 2, Title: "End Credits", StartSeconds: 6400, EndSeconds: 7200},
	}

	start, end, ok := DetectCreditsFromChapters(chapters, 7200)
	if !ok {
		t.Fatalf("expected credits chapter to be detected")
	}
	if start != 6400 || end != nil {
		t.Fatalf("expected 6400..nil (EOF), got %.1f..%v", start, end)
	}
}

func TestDetectCreditsFromChapters_None(t *testing.T) {
	chapters := []Chapter{
		{Index: 0, Title: "Intro", StartSeconds: 0, EndSeconds: 120},
		{Index: 1, Title: "Finale", StartSeconds: 5000, EndSeconds: 6900},
		{Index: 2, Title: "Post-Credits Scene", StartSeconds: 7050, EndSeconds: 7200},
	}
	if _, _, ok := DetectCreditsFromChapters(chapters, 7200); ok {
		t.Fatalf("expected no credits chapter match")
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFetchTheIntroDBCredits(t *testing.T) {
	client := &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			if r.URL.Path != "/v4/media" {
				t.Fatalf("expected /v4/media path, got %s", r.URL.Path)
			}
			if r.URL.Query().Get("duration_ms") == "" {
				t.Fatalf("expected duration_ms query param, got %s", r.URL.RawQuery)
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Body: io.NopCloser(strings.NewReader(`{
					"tvdb_id": 113,
					"type": "movie",
					"credits": [{"start_ms": 6300000, "end_ms": 7100000}]
				}`)),
				Header: make(http.Header),
			}, nil
		}),
	}

	start, end, ok := FetchTheIntroDBCredits(context.Background(), client, 27205, 7200)
	if !ok {
		t.Fatalf("expected TheIntroDB credits segment")
	}
	if start != 6300 || end == nil || *end != 7100 {
		t.Fatalf("expected 6300..7100, got %.1f..%v", start, end)
	}

	// Extended cut (e.g. 9000s) should reject a theatrical cut segment ending at 7100s
	if _, _, ok := FetchTheIntroDBCredits(context.Background(), client, 27205, 9000); ok {
		t.Fatalf("expected extended cut duration mismatch to reject theatrical TheIntroDB segment")
	}

	// end_ms: null should preserve nil endSec (end of file)
	nullEndClient := &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(strings.NewReader(`{"credits": [{"start_ms": 6300000, "end_ms": null}]}`)),
				Header:     make(http.Header),
			}, nil
		}),
	}
	startNull, endNull, okNull := FetchTheIntroDBCredits(context.Background(), nullEndClient, 27205, 7200)
	if !okNull || startNull != 6300 || endNull != nil {
		t.Fatalf("expected 6300..nil for end_ms=null, got %.1f..%v ok=%v", startNull, endNull, okNull)
	}
}

func TestParseFFmpegTailCredits(t *testing.T) {
	stderr := `
[blackdetect @ 0x1] black_start:120.5 black_end:121.2 black_duration:0.7
[silencedetect @ 0x2] silence_start: 145.0
`
	start, end, ok := ParseFFmpegTailCredits(stderr, 6000, 7200)
	if !ok {
		t.Fatalf("expected ffmpeg tail credits to be parsed")
	}
	if start != 6120.5 || end != nil {
		t.Fatalf("expected 6120.5..nil, got %.1f..%v", start, end)
	}
}
