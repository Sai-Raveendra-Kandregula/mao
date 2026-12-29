package api

import (
	"errors"
	"fmt"
	"net/http"
	"testing"

	"mao/internal/db"
	"mao/internal/stream"
)

func TestPlaybackAndTrackHelpers(t *testing.T) {
	// isUnsupportedSubtitleFormat
	for _, tc := range []struct {
		format, codec string
		want          bool
	}{
		{"PGS", "", true},
		{"", "VobSub", true},
		{"dvd_subtitle", "", true},
		{"DVB Subtitle", "", true},
		{"UTF-8", "S_TEXT/UTF8", false},
	} {
		if got := isUnsupportedSubtitleFormat(tc.format, tc.codec); got != tc.want {
			t.Fatalf("isUnsupportedSubtitleFormat(%q, %q) = %v, want %v", tc.format, tc.codec, got, tc.want)
		}
	}

	// matchesLanguagePref
	if !matchesLanguagePref("eng", "en") || !matchesLanguagePref("English", "en") || !matchesLanguagePref("en-US", "en") {
		t.Fatalf("expected English language pref matches")
	}
	if matchesLanguagePref("fr", "en") || matchesLanguagePref("", "en") || matchesLanguagePref("en", "") {
		t.Fatalf("expected non-matching language prefs to return false")
	}

	// MediaFile with Video, Audio, Text tracks and Chapters
	mediaInfo := `{
		"media": {
			"track": [
				{"@type": "Video", "ID": "1", "Format": "HEVC", "Width": "3840", "Height": "2160", "HDR_Format": "Dolby Vision"},
				{"@type": "Audio", "ID": "2", "Format": "E-AC-3", "Channels": 6, "Language": "en", "Title": "Surround"},
				{"@type": "Audio", "ID": "3", "Format": "AAC", "Channel(s)": "2 channels", "Language": "ja"},
				{"@type": "Text", "ID": "4", "Format": "UTF-8", "Language": "en", "Forced": "Yes"},
				{"@type": "Text", "ID": "5", "Format": "UTF-8", "Language": "en", "Title": "English SDH", "Default": "Yes"},
				{"@type": "Text", "ID": "6", "Format": "UTF-8", "Language": "es"}
			]
		}
	}`
	mf := db.MediaFile{
		ID:            10,
		MediaInfoJSON: mediaInfo,
		ChaptersJSON:  `[{"index":1,"title":"Intro","start_seconds":0,"end_seconds":90,"thumbnail_url":"/c/1.jpg"}]`,
	}

	item := toMediaFileItem(mf)
	if len(item.VideoTracks) != 1 || len(item.AudioTracks) != 2 || item.SubtitleTracks == nil || len(*item.SubtitleTracks) != 3 {
		t.Fatalf("unexpected extracted tracks: %+v", item)
	}
	if item.Chapters == nil || len(*item.Chapters) != 1 {
		t.Fatalf("expected 1 chapter, got %+v", item.Chapters)
	}

	// selectPreferredSubtitleTrackID: skips forced (ID 4), picks SDH (ID 5) when PreferSDH=true
	subID := selectPreferredSubtitleTrackID(mf, &db.SubtitlePreferences{
		PreferredLanguages: []string{"en"},
		PreferSDH:          true,
	})
	if subID == nil || *subID != 5 {
		t.Fatalf("expected subtitle track ID 5, got %v", subID)
	}
	if selectPreferredSubtitleTrackID(mf, nil) != nil {
		t.Fatalf("expected nil for nil prefs")
	}

	// resolveAudioTrackMeta & resolveAudioStreamIndex
	idx, codec, ch := resolveAudioTrackMeta(&mf, 3)
	if idx != 1 || codec != "AAC" || ch != 2 {
		t.Fatalf("unexpected audio meta for track 3: idx=%d codec=%q ch=%d", idx, codec, ch)
	}
	if resolveAudioStreamIndex(&mf, 2) != 0 {
		t.Fatalf("expected stream index 0 for track 2")
	}
	if _, c0, _ := resolveAudioTrackMeta(nil, 1); c0 != "" {
		t.Fatalf("expected empty on nil MediaFile")
	}

	// resolveSubtitleStreamIndex
	if subIdx := resolveSubtitleStreamIndex(&mf, 5); subIdx != 1 {
		t.Fatalf("expected subtitle stream index 1 for ID 5, got %d", subIdx)
	}
	if resolveSubtitleStreamIndex(&mf, 999) != -1 || resolveSubtitleStreamIndex(nil, 5) != -1 {
		t.Fatalf("expected -1 for missing subtitle track")
	}

	// toStreamCapabilities
	if toStreamCapabilities(nil) != nil {
		t.Fatalf("expected nil for nil ClientPlaybackCapabilities")
	}
	vCodecs := []string{"h264"}
	aCodecs := []string{"aac"}
	chMap := map[string]int{"aac": 2}
	maxCh := 2
	caps := toStreamCapabilities(&ClientPlaybackCapabilities{
		VideoCodecs:        &vCodecs,
		AudioCodecs:        &aCodecs,
		AudioChannelCodecs: &chMap,
		MaxAudioChannels:   &maxCh,
	})
	if caps == nil || len(caps.VideoCodecs) != 1 || caps.MaxAudioChannels != 2 {
		t.Fatalf("unexpected stream caps: %+v", caps)
	}

	// getMediaMimeType
	for ext, want := range map[string]string{
		"a.mkv":  "video/x-matroska",
		"a.mp4":  "video/mp4",
		"a.m4v":  "video/mp4",
		"a.webm": "video/webm",
		"a.mov":  "video/quicktime",
		"a.avi":  "video/x-msvideo",
		"a.xyz":  "application/octet-stream",
	} {
		if got := getMediaMimeType(ext); got != want {
			t.Fatalf("getMediaMimeType(%q) = %q, want %q", ext, got, want)
		}
	}
}

func TestHlsSessionErrorStatus(t *testing.T) {
	if got := hlsSessionErrorStatus(stream.ErrSessionTimeout); got != http.StatusGatewayTimeout {
		t.Fatalf("timeout status = %d, want %d", got, http.StatusGatewayTimeout)
	}
	if got := hlsSessionErrorStatus(fmt.Errorf("wrap: %w", stream.ErrSessionTimeout)); got != http.StatusGatewayTimeout {
		t.Fatalf("wrapped timeout status = %d, want %d", got, http.StatusGatewayTimeout)
	}
	if got := hlsSessionErrorStatus(errors.New("ffmpeg exited")); got != http.StatusInternalServerError {
		t.Fatalf("other error status = %d, want %d", got, http.StatusInternalServerError)
	}
}

func TestResolveResumeStartSeconds(t *testing.T) {
	tr := true
	explicit := float32(120)

	if got := resolveResumeStartSeconds(&tr, &explicit, 300, false); got != 0 {
		t.Fatalf("fromStart=true got %v, want 0", got)
	}
	if got := resolveResumeStartSeconds(nil, &explicit, 300, false); got != 120 {
		t.Fatalf("explicit start got %v, want 120", got)
	}
	if got := resolveResumeStartSeconds(nil, nil, 300, false); got != 295 {
		t.Fatalf("resume 300 got %v, want 295 (5s lead-in)", got)
	}
	if got := resolveResumeStartSeconds(nil, nil, 3, false); got != 0 {
		t.Fatalf("resume 3 got %v, want 0 (clamped)", got)
	}
	if got := resolveResumeStartSeconds(nil, nil, 5, false); got != 0 {
		t.Fatalf("resume 5 got %v, want 0 (clamped)", got)
	}
	if got := resolveResumeStartSeconds(nil, nil, 300, true); got != 0 {
		t.Fatalf("completed got %v, want 0", got)
	}
	if got := resolveResumeStartSeconds(nil, nil, 0, false); got != 0 {
		t.Fatalf("no progress got %v, want 0", got)
	}
}
