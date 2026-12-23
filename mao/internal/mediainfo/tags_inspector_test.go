package mediainfo

import (
	"slices"
	"testing"
)

func TestInspectorHelpersAndFFprobeChapters(t *testing.T) {
	for _, tc := range []struct {
		w, h int
		want string
	}{
		{3840, 2160, "4K UHD"},
		{1920, 1080, "1080p"},
		{1280, 720, "720p"},
		{720, 480, "SD"},
		{0, 0, ""},
	} {
		if got := getResolutionLabel(tc.w, tc.h); got != tc.want {
			t.Fatalf("getResolutionLabel(%d, %d) = %q, want %q", tc.w, tc.h, got, tc.want)
		}
	}

	for in, want := range map[string]string{
		"8": "7.1",
		"6": "5.1",
		"2": "2.0",
		"1": "1.0",
		"4": "4",
	} {
		if got := FormatChannels(in); got != want {
			t.Fatalf("FormatChannels(%q) = %q, want %q", in, got, want)
		}
	}

	if !contains([]string{"HEVC", "H264"}, "hevc") || contains([]string{"HEVC"}, "av1") {
		t.Fatalf("unexpected contains behavior")
	}

	chaptersJSON := []byte(`{
		"chapters": [
			{"id": 0, "start_time": "0.000", "end_time": "120.500", "tags": {"title": "Opening"}},
			{"id": 1, "start_time": "120.500", "end_time": "300.000", "tags": {}},
			{"id": 2, "start_time": "bad", "end_time": "400.0", "tags": {}}
		]
	}`)
	chapters, err := ParseFFprobeChapters(chaptersJSON)
	if err != nil || len(chapters) != 2 {
		t.Fatalf("expected 2 parsed chapters, got %d (err=%v)", len(chapters), err)
	}
	if chapters[0].Title != "Opening" || chapters[1].Title != "Chapter 2" {
		t.Fatalf("unexpected chapter titles: %+v", chapters)
	}
	if _, err := ParseFFprobeChapters([]byte("{invalid")); err == nil {
		t.Fatalf("expected error on invalid JSON")
	}
}

func TestLanguageAudioSubtitleTags(t *testing.T) {
	for in, want := range map[string]string{
		"":          "",
		"en":        "EN",
		"English":   "EN",
		"Spanish":   "ES",
		"Japanese":  "JA",
		"French":    "FR",
		"German":    "DE",
		"Italian":   "IT",
		"Korean":    "KO",
		"Chinese":   "ZH",
		"Hindi":     "HI",
		"Portuguese": "PT",
		"Russian":   "RU",
		"Arabic":    "AR",
		"Swedish":   "SWE",
	} {
		if got := FormatLanguageTag(in); got != want {
			t.Fatalf("FormatLanguageTag(%q) = %q, want %q", in, got, want)
		}
	}

	audioTags := DeriveAudioTrackTags(map[string]interface{}{
		"Format":   "MLP FBA",
		"Format_Commercial_IfAny": "Dolby TrueHD with Dolby Atmos",
		"Channels": "8",
		"Language": "English",
	})
	if !slices.Contains(audioTags, "7.1") || !slices.Contains(audioTags, "EN") {
		t.Fatalf("expected 7.1 and EN in audio tags, got %v", audioTags)
	}

	subSDH := DeriveSubtitleTrackTags(map[string]interface{}{
		"Language_String": "Japanese",
		"Title":           "Japanese SDH",
	})
	if !slices.Contains(subSDH, "SUB: JA") || !slices.Contains(subSDH, "SDH") {
		t.Fatalf("expected SUB: JA and SDH, got %v", subSDH)
	}

	subCC := DeriveSubtitleTrackTags(map[string]interface{}{
		"Title": "English [CC]",
	})
	if !slices.Contains(subCC, "SUB") || !slices.Contains(subCC, "CC") {
		t.Fatalf("expected SUB and CC, got %v", subCC)
	}
}
