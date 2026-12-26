package db

import (
	"context"
	"testing"
)

func TestFilterHelpersAllBranches(t *testing.T) {
	// normalizeVideoCodec
	for _, tc := range []struct{ in, want string }{
		{"", ""},
		{"HEVC", "HEVC"},
		{"x265", "HEVC"},
		{"AVC", "H.264"},
		{"h264", "H.264"},
		{"AV1", "AV1"},
		{"VP9", "VP9"},
		{"VP8", "VP8"},
		{"MPEG-4", "MPEG-4"},
		{"mpeg4", "MPEG-4"},
		{"vc1", "VC1"},
	} {
		if got := normalizeVideoCodec(tc.in); got != tc.want {
			t.Fatalf("normalizeVideoCodec(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	// extractHDRTags
	if got := extractHDRTags(""); len(got) != 1 || got[0] != "SDR" {
		t.Fatalf("expected SDR, got %v", got)
	}
	if got := extractHDRTags("Dolby Vision / HDR10+ / HDR10 / HLG"); len(got) != 4 {
		t.Fatalf("expected 4 HDR tags, got %v", got)
	}
	if got := extractHDRTags("Generic HDR"); len(got) != 1 || got[0] != "HDR" {
		t.Fatalf("expected HDR, got %v", got)
	}

	// normalizeChannelLayout
	for _, tc := range []struct{ in, want string }{
		{"8", "7.1"}, {"7.1", "7.1"},
		{"6", "5.1"}, {"5.1", "5.1"},
		{"2", "2.0"}, {"2.0", "2.0"},
		{"1", "1.0"}, {"1.0", "1.0"},
		{"4.0", "4.0"},
	} {
		if got := normalizeChannelLayout(tc.in); got != tc.want {
			t.Fatalf("normalizeChannelLayout(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	// formatLangCode
	for _, tc := range []struct{ in, want string }{
		{"", ""},
		{"en", "EN"},
		{"english", "EN"},
		{"spanish", "ES"},
		{"japanese", "JA"},
		{"french", "FR"},
		{"german", "DE"},
		{"italian", "IT"},
		{"korean", "KO"},
		{"mandarin", "ZH"},
		{"hindi", "HI"},
		{"portuguese", "PT"},
		{"russian", "RU"},
		{"telugu", "TEL"},
	} {
		if got := formatLangCode(tc.in); got != tc.want {
			t.Fatalf("formatLangCode(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	// resolveAudioTrackCodecForFilter
	trackCases := []struct {
		track map[string]interface{}
		want  string
	}{
		{map[string]interface{}{"Format": "MLP FBA", "Format_AdditionalFeatures": "16-ch"}, "TrueHD Atmos"},
		{map[string]interface{}{"Format": "E-AC-3", "Format_Commercial_IfAny": "Dolby Digital Plus with Dolby Atmos"}, "DD+ Atmos"},
		{map[string]interface{}{"Format_Commercial_IfAny": "Dolby Atmos"}, "Atmos"},
		{map[string]interface{}{"Format": "TrueHD"}, "TrueHD"},
		{map[string]interface{}{"Format": "DTS", "Format_Commercial_IfAny": "DTS:X"}, "DTS:X"},
		{map[string]interface{}{"Format": "DTS", "Format_Profile": "MA / Core"}, "DTS-HD MA"},
		{map[string]interface{}{"Format": "DTS-HD High Resolution"}, "DTS-HD"},
		{map[string]interface{}{"Format": "DTS"}, "DTS"},
		{map[string]interface{}{"Format": "E-AC-3"}, "DD+"},
		{map[string]interface{}{"Format": "AC-3"}, "DD"},
		{map[string]interface{}{"Format": "FLAC"}, "FLAC"},
		{map[string]interface{}{"Format": "AAC"}, "AAC"},
		{map[string]interface{}{"Format": "PCM"}, "PCM"},
		{map[string]interface{}{"Format": "Opus"}, "Opus"},
		{map[string]interface{}{"Format": "Vorbis"}, "Vorbis"},
		{map[string]interface{}{"Format": "Unknown"}, ""},
	}
	for _, tc := range trackCases {
		if got := resolveAudioTrackCodecForFilter(tc.track); got != tc.want {
			t.Fatalf("resolveAudioTrackCodecForFilter(%v) = %q, want %q", tc.track, got, tc.want)
		}
	}

	// resolveCodecStringForFilter
	strCases := []struct{ in, want string }{
		{"TrueHD Atmos", "TrueHD Atmos"},
		{"DD+ Atmos", "DD+ Atmos"},
		{"Atmos", "Atmos"},
		{"TrueHD", "TrueHD"},
		{"DTS:X", "DTS:X"},
		{"DTS-HD MA", "DTS-HD MA"},
		{"DTS-HD HRA", "DTS-HD"},
		{"DTS", "DTS"},
		{"E-AC-3", "DD+"},
		{"Dolby Digital", "DD"},
		{"FLAC", "FLAC"},
		{"AAC", "AAC"},
		{"PCM", "PCM"},
		{"Opus", "Opus"},
		{"Vorbis", "Vorbis"},
		{"Other", ""},
	}
	for _, tc := range strCases {
		if got := resolveCodecStringForFilter(tc.in); got != tc.want {
			t.Fatalf("resolveCodecStringForFilter(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestFiltersSearchAndPeopleDB(t *testing.T) {
	database, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	ctx := context.Background()
	_, prof, err := database.CreateAdminSetup(ctx, "admin", "pass1234", "Admin", "#fff", nil)
	if err != nil {
		t.Fatal(err)
	}
	lib, err := database.CreateLibrary(ctx, "Movies", "/movies")
	if err != nil {
		t.Fatal(err)
	}
	movieID := 10
	_ = database.SaveMovie(ctx, movieID, map[string]any{
		"id":           movieID,
		"title":        "Dune",
		"overview":     "Desert planet.",
		"release_date": "2021-10-22",
		"vote_average": 8.1,
		"genres":       []map[string]any{{"id": 1, "name": "Sci-Fi"}},
		"credits": map[string]any{
			"cast": []map[string]any{{"id": 99, "name": "Timothee", "profile_url": "/images/p/99.jpg"}},
			"crew": []map[string]any{},
		},
	})

	miJSON := `{"media":{"track":[{"@type":"Audio","Format":"E-AC-3","Language":"en","Channels":"6"},{"@type":"Audio","Format":"AAC","Language":"fr","Channels":"2"},{"@type":"Text","Format":"UTF-8","Language":"en"}]}}`
	_ = database.UpsertMediaFile(ctx, &MediaFile{
		LibraryID:       lib.ID,
		FilePath:        "/movies/dune.mkv",
		FileName:        "dune.mkv",
		Extension:       ".mkv",
		MovieID:         &movieID,
		MatchStatus:     "matched",
		VideoCodec:      "HEVC",
		ResolutionLabel: "4K",
		HDRFormat:       "Dolby Vision",
		AudioCodec:      "DD+",
		AudioChannels:   "5.1",
		MediaInfoJSON:   miJSON,
		ChaptersJSON:    `[{"index":1,"title":"Intro","start_seconds":0,"end_seconds":60}]`,
	})

	// ListMoviesFiltered with multiple filter combinations
	boolT := true
	minR := 7.0
	res, err := database.ListMoviesFiltered(ctx, MovieFilterParams{
		ProfileID:     prof.ID,
		Query:         "dune",
		Genres:        []string{"Sci-Fi"},
		Decades:       []string{"2020s"},
		Containers:    []string{"mkv"},
		Resolutions:       []string{"4K"},
		HDR:               []string{"Dolby Vision"},
		VideoCodecs:       []string{"HEVC"},
		AudioFormats:      []string{"DD+"},
		AudioChannels:     []string{"5.1"},
		AudioLanguages:    []string{"EN"},
		SubtitleLanguages: []string{"EN"},
		HasChapters:   &boolT,
		HasSubs:       &boolT,
		MultiAudio:    &boolT,
		DolbyVision:   &boolT,
		MinRating:     &minR,
		Sort:          "rating_desc",
		Limit:         20,
		Offset:        0,
	})
	if err != nil || len(res) != 1 {
		t.Fatalf("ListMoviesFiltered failed: %v len=%d", err, len(res))
	}

	opts, err := database.GetMovieFilterOptions(ctx)
	if err != nil || len(opts.Genres) == 0 {
		t.Fatalf("GetMovieFilterOptions failed: %v", err)
	}

	// Searchable movies
	searchable, err := database.ListSearchableMovies(ctx)
	if err != nil || len(searchable) != 1 {
		t.Fatalf("ListSearchableMovies failed: %v len=%d", err, len(searchable))
	}
	if len(appendUnique(appendUnique([]string{"a"}, "a"), "b")) != 2 {
		t.Fatalf("appendUnique failed")
	}

	// People: UpsertPerson + GetPersonByID (found + missing) + GetPersonProfileURLs + GetBasicPersonFromMovies
	bio := "Actor bio"
	if err := database.UpsertPerson(ctx, &PersonRecord{ID: 99, Name: "Timothee", Biography: &bio, Popularity: 50}); err != nil {
		t.Fatal(err)
	}
	p, err := database.GetPersonByID(ctx, 99)
	if err != nil || p == nil || p.Name != "Timothee" {
		t.Fatalf("GetPersonByID(99) failed: %v %+v", err, p)
	}
	missingP, err := database.GetPersonByID(ctx, 99999)
	if err != nil || missingP != nil {
		t.Fatalf("expected nil for missing person, got %v %+v", err, missingP)
	}
	if _, err := database.GetPersonProfileURLs(ctx, []int{99}); err != nil {
		t.Fatal(err)
	}
	if bp, err := database.GetBasicPersonFromMovies(ctx, 99); err != nil || bp == nil {
		t.Fatalf("GetBasicPersonFromMovies failed: %v %+v", err, bp)
	}
}

func TestPersonIdFilter_RestrictsCrewToDisplayedJobs(t *testing.T) {
	database, err := Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()
	ctx := context.Background()

	pid := 501

	// Movie 1: person in cast -> should match
	if err := database.SaveMovie(ctx, 101, map[string]any{
		"id":       101,
		"title":    "Cast Movie",
		"overview":     "x",
		"release_date": "2020-01-01",
		"vote_average": 7.0,
		"credits": map[string]any{
			"cast": []map[string]any{{"id": pid, "name": "Test Person", "character": "Lead"}},
			"crew": []map[string]any{},
		},
	}); err != nil {
		t.Fatal(err)
	}

	// Movie 2: person in crew as Director -> should match
	if err := database.SaveMovie(ctx, 102, map[string]any{
		"id":       102,
		"title":    "Director Movie",
		"overview":     "x",
		"release_date": "2020-01-01",
		"vote_average": 7.0,
		"credits": map[string]any{
			"cast": []map[string]any{},
			"crew": []map[string]any{{"id": pid, "name": "Test Person", "job": "Director"}},
		},
	}); err != nil {
		t.Fatal(err)
	}

	// Movie 3: person in crew as Producer (not displayed) -> should NOT match
	if err := database.SaveMovie(ctx, 103, map[string]any{
		"id":       103,
		"title":    "Producer Movie",
		"overview":     "x",
		"release_date": "2020-01-01",
		"vote_average": 7.0,
		"credits": map[string]any{
			"cast": []map[string]any{},
			"crew": []map[string]any{{"id": pid, "name": "Test Person", "job": "Producer"}},
		},
	}); err != nil {
		t.Fatal(err)
	}

	movies, err := database.ListMoviesFiltered(ctx, MovieFilterParams{PersonID: &pid, Limit: 20})
	if err != nil {
		t.Fatalf("ListMoviesFiltered failed: %v", err)
	}
	if len(movies) != 2 {
		t.Fatalf("expected 2 movies (cast + Director), got %d", len(movies))
	}
	for _, m := range movies {
		if m.ID == 103 {
			t.Fatalf("unexpected Producer Movie (103) matched PersonID filter")
		}
	}
}
