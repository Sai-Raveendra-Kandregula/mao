package db

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func TestListMoviesFilteredAndOptions(t *testing.T) {
	ctx := context.Background()
	d, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("failed to open db: %v", err)
	}
	defer d.Close()

	lib, err := d.CreateLibrary(ctx, "Movies", "/movies")
	if err != nil {
		t.Fatalf("failed to create library: %v", err)
	}

	if err := d.SaveMovie(ctx, 1, map[string]interface{}{
		"id":           1,
		"title":        "Dune",
		"overview":     "Desert epic",
		"release_date": "2021-10-22",
		"vote_average": 8.2,
		"genres":       []map[string]interface{}{{"name": "Sci-Fi"}},
	}); err != nil {
		t.Fatalf("SaveMovie 1: %v", err)
	}

	if err := d.SaveMovie(ctx, 2, map[string]interface{}{
		"id":           2,
		"title":        "Classic Film",
		"overview":     "Old classic",
		"release_date": "1985-05-01",
		"vote_average": 6.4,
		"genres":       []map[string]interface{}{{"name": "Drama"}},
	}); err != nil {
		t.Fatalf("SaveMovie 2: %v", err)
	}

	m1 := 1
	m2 := 2

	// Movie 1: 2 files, 4K Dolby Vision HEVC MKV with chapters, subs, multi-audio (TrueHD Atmos EN + DD+ JA)
	mediaInfo1 := `{"media":{"track":[
		{"@type":"Audio","Format":"MLP FBA 16-ch","Format_Commercial_IfAny":"Dolby TrueHD with Dolby Atmos","Channels":"8","Language":"en"},
		{"@type":"Audio","Format":"E-AC-3","Channels":"6","Language":"ja"},
		{"@type":"Text","Language":"en"}
	]}}`
	if err := d.UpsertMediaFile(ctx, &MediaFile{
		LibraryID:       lib.ID,
		FilePath:        "/movies/dune.2160p.mkv",
		FileName:        "dune.2160p.mkv",
		FileSize:        1000,
		Extension:       ".mkv",
		ModTime:         time.Now(),
		MovieID:         &m1,
		MatchStatus:     "matched",
		MediaInfoJSON:   mediaInfo1,
		VideoCodec:      "HEVC",
		ResolutionLabel: "4K UHD",
		HDRFormat:       "Dolby Vision, HDR10",
		ChaptersJSON:    `[{"index":1,"title":"Part 1","start_seconds":0,"end_seconds":100}]`,
	}); err != nil {
		t.Fatalf("UpsertMediaFile 1a: %v", err)
	}
	if err := d.UpsertMediaFile(ctx, &MediaFile{
		LibraryID:       lib.ID,
		FilePath:        "/movies/dune.1080p.mp4",
		FileName:        "dune.1080p.mp4",
		FileSize:        500,
		Extension:       ".mp4",
		ModTime:         time.Now(),
		MovieID:         &m1,
		MatchStatus:     "matched",
		VideoCodec:      "AVC",
		ResolutionLabel: "1080p",
		AudioCodec:      "AAC",
		AudioChannels:   "2.0",
	}); err != nil {
		t.Fatalf("UpsertMediaFile 1b: %v", err)
	}

	// Movie 2: 1 file, SD VP8 WebM, no chapters, no subs, single audio
	mediaInfo2 := `{"media":{"track":[{"@type":"Audio","Format":"Vorbis","Channels":"2","Language":"fr"}]}}`
	if err := d.UpsertMediaFile(ctx, &MediaFile{
		LibraryID:     lib.ID,
		FilePath:      "/movies/classic.webm",
		FileName:      "classic.webm",
		FileSize:      300,
		Extension:     "webm",
		ModTime:       time.Now(),
		MovieID:       &m2,
		MatchStatus:   "matched",
		MediaInfoJSON: mediaInfo2,
		VideoCodec:    "VP8",
	}); err != nil {
		t.Fatalf("UpsertMediaFile 2: %v", err)
	}

	ptrBool := func(b bool) *bool { return &b }
	ptrFloat := func(f float64) *float64 { return &f }

	assertIDs := func(name string, p MovieFilterParams, wantIDs ...int) {
		t.Helper()
		rows, err := d.ListMoviesFiltered(ctx, p)
		if err != nil {
			t.Fatalf("%s: query failed: %v", name, err)
		}
		if len(rows) != len(wantIDs) {
			t.Fatalf("%s: got %d rows, want %d", name, len(rows), len(wantIDs))
		}
		for i, id := range wantIDs {
			if rows[i].ID != id {
				t.Fatalf("%s: row[%d] ID = %d, want %d", name, i, rows[i].ID, id)
			}
		}
	}

	assertIDs("has_chapters=true", MovieFilterParams{HasChapters: ptrBool(true)}, 1)
	assertIDs("has_chapters=false", MovieFilterParams{HasChapters: ptrBool(false)}, 2)
	assertIDs("has_subs=true", MovieFilterParams{HasSubs: ptrBool(true)}, 1)
	assertIDs("has_subs=false", MovieFilterParams{HasSubs: ptrBool(false)}, 2)
	assertIDs("multi_audio=true", MovieFilterParams{MultiAudio: ptrBool(true)}, 1)
	assertIDs("multi_audio=false", MovieFilterParams{MultiAudio: ptrBool(false)}, 2)
	assertIDs("multiple_files=true", MovieFilterParams{MultipleFiles: ptrBool(true)}, 1)
	assertIDs("multiple_files=false", MovieFilterParams{MultipleFiles: ptrBool(false)}, 2)
	assertIDs("dolby_vision=true", MovieFilterParams{DolbyVision: ptrBool(true)}, 1)
	assertIDs("dolby_vision=false", MovieFilterParams{DolbyVision: ptrBool(false)}, 2)
	assertIDs("resolution=SD", MovieFilterParams{Resolutions: []string{"SD"}}, 2)
	assertIDs("audio_format=TrueHD Atmos", MovieFilterParams{AudioFormats: []string{"TrueHD Atmos"}}, 1)
	assertIDs("audio_lang=JA", MovieFilterParams{AudioLanguages: []string{"JA"}}, 1)
	assertIDs("sub_lang=EN", MovieFilterParams{SubtitleLanguages: []string{"EN"}}, 1)
	assertIDs("decade=pre_1990", MovieFilterParams{Decades: []string{"pre_1990"}}, 2)
	assertIDs("min_rating=8.0", MovieFilterParams{MinRating: ptrFloat(8.0)}, 1)
	assertIDs("container=MKV", MovieFilterParams{Containers: []string{"MKV"}}, 1)
	assertIDs("container=MP4", MovieFilterParams{Containers: []string{"MP4"}}, 1)
	assertIDs("container=WEBM", MovieFilterParams{Containers: []string{"WEBM"}}, 2)

	opts, err := d.GetMovieFilterOptions(ctx)
	if err != nil {
		t.Fatalf("GetMovieFilterOptions: %v", err)
	}
	if len(opts.Containers) != 3 || len(opts.Resolutions) == 0 || len(opts.AudioLanguages) != 3 {
		t.Fatalf("unexpected filter options: %+v", opts)
	}
}

func TestPersonFilterIndexing(t *testing.T) {
	ctx := context.Background()
	d, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("NewDB: %v", err)
	}
	defer d.Close()

	if err := d.SaveMovie(ctx, 1, map[string]interface{}{
		"id":           1,
		"title":        "Movie One",
		"overview":     "",
		"release_date": "2020-01-01",
		"credits": map[string]interface{}{
			"cast": []map[string]interface{}{{"id": 100, "name": "Actor A", "character": "Hero"}},
			"crew": []map[string]interface{}{{"id": 200, "name": "Director B", "job": "Director"}},
		},
	}); err != nil {
		t.Fatalf("SaveMovie 1: %v", err)
	}

	if err := d.SaveMovie(ctx, 2, map[string]interface{}{
		"id":           2,
		"title":        "Movie Two",
		"overview":     "",
		"release_date": "2021-01-01",
		"credits": map[string]interface{}{
			"cast": []map[string]interface{}{{"id": 200, "name": "Director B", "character": "Cameo"}},
			"crew": []map[string]interface{}{{"id": 300, "name": "Writer C", "job": "Director"}},
		},
	}); err != nil {
		t.Fatalf("SaveMovie 2: %v", err)
	}

	ptrInt := func(v int) *int { return &v }
	rows, err := d.ListMoviesFiltered(ctx, MovieFilterParams{PersonID: ptrInt(100), Limit: 10})
	if err != nil || len(rows) != 1 || rows[0].ID != 1 {
		t.Fatalf("expected movie 1 for cast person 100, got %+v (err=%v)", rows, err)
	}

	rows, err = d.ListMoviesFiltered(ctx, MovieFilterParams{PersonID: ptrInt(200), Limit: 10})
	if err != nil || len(rows) != 2 {
		t.Fatalf("expected 2 movies for person 200 (crew+cast), got %+v (err=%v)", rows, err)
	}

	rows, err = d.ListMoviesFiltered(ctx, MovieFilterParams{PersonID: ptrInt(300), Limit: 10})
	if err != nil || len(rows) != 1 || rows[0].ID != 2 {
		t.Fatalf("expected movie 2 for crew person 300, got %+v (err=%v)", rows, err)
	}
}
