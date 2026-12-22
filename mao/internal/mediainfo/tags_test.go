package mediainfo

import (
	"reflect"
	"testing"

	"mao/internal/db"
)

func TestDeriveDisplayTags_SingleCodecPerTrack(t *testing.T) {
	// Case 1: DTS-HD Master Audio track (contains DTS core and DTS-HD extensions)
	dtsHdRawJSON := `{
		"media": {
			"track": [
				{
					"@type": "Audio",
					"Format": "DTS",
					"Format_Commercial_IfAny": "DTS-HD Master Audio",
					"Format_AdditionalFeatures": "XLL",
					"Format_Profile": "MA / Core",
					"CodecID": "A_DTS",
					"Channels": "6",
					"Title": "Movie.2020.2160p.BluRay.REMUX.HEVC.DTS-HD.MA.5.1"
				}
			]
		}
	}`

	files := []db.MediaFile{
		{
			ResolutionLabel: "4K UHD",
			HDRFormat:       "SMPTE ST 2086 / HDR10",
			MediaInfoJSON:   dtsHdRawJSON,
		},
	}

	tags := DeriveDisplayTags(files)
	expected := []string{"4K UHD", "HDR10", "DTS-HD MA", "5.1"}
	if !reflect.DeepEqual(tags, expected) {
		t.Fatalf("expected %v, got %v", expected, tags)
	}

	// Case 2: Dolby TrueHD with Dolby Atmos (should emit only 'TrueHD Atmos', no separate 'TrueHD' or 'Atmos')
	atmosRawJSON := `{
		"media": {
			"track": [
				{
					"@type": "Audio",
					"Format": "MLP FBA",
					"Format_Commercial_IfAny": "Dolby TrueHD with Dolby Atmos",
					"Format_AdditionalFeatures": "16-ch",
					"CodecID": "A_TRUEHD",
					"Channels": "8",
					"Title": "Surround 7.1"
				},
				{
					"@type": "Audio",
					"Format": "AC-3",
					"Format_Commercial_IfAny": "Dolby Digital",
					"Channels": "2",
					"Title": "Commentary with Director"
				}
			]
		}
	}`

	filesAtmos := []db.MediaFile{
		{
			ResolutionLabel: "4K UHD",
			HDRFormat:       "Dolby Vision / HDR10+",
			MediaInfoJSON:   atmosRawJSON,
		},
	}

	tagsAtmos := DeriveDisplayTags(filesAtmos)
	expectedAtmos := []string{"4K UHD", "Dolby Vision", "HDR10+", "TrueHD Atmos", "7.1"}
	if !reflect.DeepEqual(tagsAtmos, expectedAtmos) {
		t.Fatalf("expected %v, got %v", expectedAtmos, tagsAtmos)
	}

	// Case 3: IMAX filename detection
	imaxTags := DeriveVideoTags(db.MediaFile{
		FileName:        "Dune.Part.Two.2024.IMAX.2160p.WEB-DL.mkv",
		ResolutionLabel: "4K UHD",
		HDRFormat:       "Dolby Vision",
	})
	expectedIMAX := []string{"4K UHD", "IMAX", "Dolby Vision"}
	if !reflect.DeepEqual(imaxTags, expectedIMAX) {
		t.Fatalf("expected %v, got %v", expectedIMAX, imaxTags)
	}

	// Case 3: DTS:X (should emit 'DTS:X', not DTS-HD MA, DTS-HD, or DTS)
	dtsXRawJSON := `{
		"media": {
			"track": [
				{
					"@type": "Audio",
					"Format": "DTS",
					"Format_Commercial_IfAny": "DTS-HD MA + DTS:X",
					"Format_AdditionalFeatures": "XLL X",
					"CodecID": "A_DTS",
					"Channels": "8"
				}
			]
		}
	}`

	filesDtsX := []db.MediaFile{
		{
			ResolutionLabel: "1080p",
			HDRFormat:       "SDR",
			MediaInfoJSON:   dtsXRawJSON,
		},
	}

	tagsDtsX := DeriveDisplayTags(filesDtsX)
	expectedDtsX := []string{"1080p", "DTS:X", "7.1"}
	if !reflect.DeepEqual(tagsDtsX, expectedDtsX) {
		t.Fatalf("expected %v, got %v", expectedDtsX, tagsDtsX)
	}

	// Case 4: Subtitles with SDH track (should emit 'CC' and 'SDH')
	sdhRawJSON := `{
		"media": {
			"track": [
				{
					"@type": "Video",
					"Format": "HEVC"
				},
				{
					"@type": "Audio",
					"Format": "AC-3",
					"Format_Commercial_IfAny": "Dolby Digital",
					"Channels": "6"
				},
				{
					"@type": "Text",
					"Format": "PGS",
					"Title": "English (SDH)",
					"Language": "en"
				}
			]
		}
	}`

	filesSDH := []db.MediaFile{
		{
			ResolutionLabel: "4K UHD",
			HDRFormat:       "HDR10",
			MediaInfoJSON:   sdhRawJSON,
		},
	}

	tagsSDH := DeriveDisplayTags(filesSDH)
	expectedSDH := []string{"4K UHD", "HDR10", "DD", "5.1", "CC", "SDH"}
	if !reflect.DeepEqual(tagsSDH, expectedSDH) {
		t.Fatalf("expected %v, got %v", expectedSDH, tagsSDH)
	}

	// Case 5: Regular Subtitles without SDH (should emit 'CC' but not 'SDH')
	regularSubRawJSON := `{
		"media": {
			"track": [
				{
					"@type": "Audio",
					"Format": "AAC",
					"Channels": "2"
				},
				{
					"@type": "Text",
					"Format": "UTF-8",
					"Title": "Spanish",
					"Language": "es"
				}
			]
		}
	}`

	filesRegSub := []db.MediaFile{
		{
			ResolutionLabel: "1080p",
			HDRFormat:       "SDR",
			MediaInfoJSON:   regularSubRawJSON,
		},
	}

	tagsRegSub := DeriveDisplayTags(filesRegSub)
	expectedRegSub := []string{"1080p", "AAC", "CC"}
	if !reflect.DeepEqual(tagsRegSub, expectedRegSub) {
		t.Fatalf("expected %v, got %v", expectedRegSub, tagsRegSub)
	}
}
