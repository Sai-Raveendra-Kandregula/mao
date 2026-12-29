package api

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"mao/internal/db"
	"mao/internal/media"
	"mao/internal/tmdb"
)

func TestTVShowsEndToEndAPI(t *testing.T) {
	ctx := context.Background()
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer database.Close()

	imagesDir := t.TempDir()
	store, err := media.NewStorage(imagesDir)
	if err != nil {
		t.Fatalf("new storage: %v", err)
	}

	tmdbClient := tmdb.NewClientWithHTTPClient("tok", &http.Client{
		Transport: apiRoundTripFunc(func(req *http.Request) (*http.Response, error) {
			switch {
			case strings.Contains(req.URL.Path, "/search/tv"):
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(strings.NewReader(`{"page":1,"total_results":1,"results":[{"id":1396,"name":"Breaking Bad","original_name":"Breaking Bad","first_air_date":"2008-01-20","overview":"Chem teacher"}]}`)),
					Header:     make(http.Header),
				}, nil
			case req.URL.Path == "/3/tv/1396":
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(strings.NewReader(`{"id":1396,"name":"Breaking Bad","original_name":"Breaking Bad","overview":"Chem teacher","first_air_date":"2008-01-20","status":"Ended","vote_average":8.9,"number_of_seasons":5,"number_of_episodes":62,"genres":[{"id":18,"name":"Drama"}],"seasons":[{"id":3572,"season_number":1,"name":"Season 1","episode_count":2}]}`)),
					Header:     make(http.Header),
				}, nil
			case req.URL.Path == "/3/tv/1396/credits":
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(strings.NewReader(`{"id":1396,"cast":[{"id":17419,"name":"Bryan Cranston","character":"Walter White","order":0}],"crew":[]}`)),
					Header:     make(http.Header),
				}, nil
			case req.URL.Path == "/3/tv/1396/images":
				return &http.Response{
					StatusCode: http.StatusOK,
					Body:       io.NopCloser(strings.NewReader(`{"id":1396,"backdrops":[],"logos":[],"posters":[]}`)),
					Header:     make(http.Header),
				}, nil
			case req.URL.Path == "/3/tv/1396/season/1":
				return &http.Response{
					StatusCode: http.StatusOK,
					Body: io.NopCloser(strings.NewReader(`{
						"id":3572,"season_number":1,"name":"Season 1","air_date":"2008-01-20",
						"episodes":[
							{"id":62085,"season_number":1,"episode_number":1,"name":"Pilot","overview":"Ep 1","air_date":"2008-01-20","runtime":58},
							{"id":62086,"season_number":1,"episode_number":2,"name":"Cat's in the Bag...","overview":"Ep 2","air_date":"2008-01-27","runtime":48}
						]
					}`)),
					Header: make(http.Header),
				}, nil
			default:
				return &http.Response{
					StatusCode: http.StatusNotFound,
					Body:       io.NopCloser(strings.NewReader(`{}`)),
					Header:     make(http.Header),
				}, nil
			}
		}),
	})

	srv := NewServer(database, store, tmdbClient)
	router, err := SetupRouter(srv, imagesDir)
	if err != nil {
		t.Fatalf("setup router: %v", err)
	}

	w := doJSONRequest(t, router, "POST", "/api/auth/setup", "", SetupServerRequest{
		ServerName:       "MaoTest",
		AdminUsername:    "admin",
		AdminPassword:    "pass1234",
		AdminProfileName: "Owner",
	})
	var setupRes AuthLoginResponse
	_ = json.Unmarshal(w.Body.Bytes(), &setupRes)
	token := setupRes.Token

	// 1. Create TV Library
	tvDir := t.TempDir()
	libType := CreateLibraryRequestTypeTv
	wLib := doJSONRequest(t, router, "POST", "/api/libraries", token, CreateLibraryRequest{
		Name: "TV Shows",
		Path: tvDir,
		Type: &libType,
	})
	if wLib.Code != http.StatusCreated {
		t.Fatalf("CreateLibrary tv failed: %d %s", wLib.Code, wLib.Body.String())
	}
	var createdLib Library
	_ = json.Unmarshal(wLib.Body.Bytes(), &createdLib)
	if createdLib.Id != 1 && createdLib.Type != LibraryTypeTv {
		t.Fatalf("expected library type tv, got %q", createdLib.Type)
	}

	// 2. Search TMDB with type=tv
	wSearch := doJSONRequest(t, router, "GET", "/api/tmdb/search?query=Breaking+Bad&type=tv", token, nil)
	if wSearch.Code != http.StatusOK {
		t.Fatalf("SearchTmdbMovies type=tv failed: %d %s", wSearch.Code, wSearch.Body.String())
	}
	var tmdbResults []TmdbSearchResult
	_ = json.Unmarshal(wSearch.Body.Bytes(), &tmdbResults)
	if len(tmdbResults) != 1 || tmdbResults[0].Id != 1396 || tmdbResults[0].Title != "Breaking Bad" {
		t.Fatalf("unexpected TMDB TV search results: %+v", tmdbResults)
	}

	// 3. Create unmatched media file and manually match to TV show + S01E01
	epFile := filepath.Join(tvDir, "Breaking.Bad.S01E01.webm")
	if err := os.WriteFile(epFile, []byte("fake-webm-data"), 0o644); err != nil {
		t.Fatalf("write epFile: %v", err)
	}
	mf := &db.MediaFile{
		LibraryID:       createdLib.Id,
		FilePath:        epFile,
		FileName:        "Breaking.Bad.S01E01.webm",
		FileSize:        14,
		Extension:       "webm",
		ModTime:         time.Now(),
		MatchStatus:     "unmatched",
		VideoCodec:      "vp9",
		AudioCodec:      "opus",
		DurationSeconds: 3480,
	}
	if err := database.UpsertMediaFile(ctx, mf); err != nil {
		t.Fatalf("UpsertMediaFile failed: %v", err)
	}

	showID := 1396
	sNum := 1
	eNum := 1
	wMatch := doJSONRequest(t, router, "POST", "/api/media/1/match", token, MatchMediaRequest{
		ShowId:        &showID,
		SeasonNumber:  &sNum,
		EpisodeNumber: &eNum,
	})
	if wMatch.Code != http.StatusOK {
		t.Fatalf("MatchMediaFile tv failed: %d %s", wMatch.Code, wMatch.Body.String())
	}

	// 4. GetShows, GetShowById, GetShowSeason
	wShows := doJSONRequest(t, router, "GET", "/api/shows", token, nil)
	if wShows.Code != http.StatusOK {
		t.Fatalf("GetShows failed: %d %s", wShows.Code, wShows.Body.String())
	}
	var shows []ShowSummary
	_ = json.Unmarshal(wShows.Body.Bytes(), &shows)
	if len(shows) != 1 || shows[0].Id != 1396 {
		t.Fatalf("unexpected GetShows: %+v", shows)
	}

	wShow := doJSONRequest(t, router, "GET", "/api/shows/1396", token, nil)
	if wShow.Code != http.StatusOK {
		t.Fatalf("GetShowById failed: %d %s", wShow.Code, wShow.Body.String())
	}
	var showDetail ShowDetails
	_ = json.Unmarshal(wShow.Body.Bytes(), &showDetail)
	if showDetail.Name != "Breaking Bad" || len(showDetail.Seasons) == 0 {
		t.Fatalf("unexpected ShowDetails: %+v", showDetail)
	}

	wSeason := doJSONRequest(t, router, "GET", "/api/shows/1396/seasons/1", token, nil)
	if wSeason.Code != http.StatusOK {
		t.Fatalf("GetShowSeason failed: %d %s", wSeason.Code, wSeason.Body.String())
	}
	var seasonDetail SeasonDetails
	_ = json.Unmarshal(wSeason.Body.Bytes(), &seasonDetail)
	if len(seasonDetail.Episodes) != 2 || len(seasonDetail.Episodes[0].MediaFiles) != 1 {
		t.Fatalf("unexpected SeasonDetails: %+v", seasonDetail)
	}
	ep1ID := seasonDetail.Episodes[0].Id

	// 5. Watchlist & Reaction
	wWL := doJSONRequest(t, router, "POST", "/api/shows/1396/watchlist", token, nil)
	if wWL.Code != http.StatusNoContent {
		t.Fatalf("AddShowToWatchlist failed: %d %s", wWL.Code, wWL.Body.String())
	}
	wReact := doJSONRequest(t, router, "POST", "/api/shows/1396/reaction", token, SetMovieReactionRequest{
		Reaction: "love",
	})
	if wReact.Code != http.StatusOK {
		t.Fatalf("SetShowReaction failed: %d %s", wReact.Code, wReact.Body.String())
	}

	// 6. Episode progress & Playback session
	pos := 500
	dur := 3480
	audID := 2
	subID := 5
	wProg := doJSONRequest(t, router, "PUT", "/api/user/episode-progress/1", token, UpdateWatchProgressRequest{
		AudioTrackId:    &audID,
		SubtitleTrackId: &subID,
		PositionSeconds: pos,
		DurationSeconds: dur,
	})
	if wProg.Code != http.StatusNoContent {
		t.Fatalf("UpdateEpisodeWatchProgress failed: %d %s", wProg.Code, wProg.Body.String())
	}

	wSess := doJSONRequest(t, router, "POST", "/api/episodes/1/playback/session", token, map[string]interface{}{
		"media_file_id": mf.ID,
		"capabilities": map[string]interface{}{
			"video_codecs":       []string{"vp9"},
			"audio_codecs":       []string{"opus"},
			"max_audio_channels": 2,
		},
	})
	if wSess.Code != http.StatusOK {
		t.Fatalf("CreateEpisodePlaybackSession failed: %d %s", wSess.Code, wSess.Body.String())
	}
	var sessRes PlaybackSessionResponse
	_ = json.Unmarshal(wSess.Body.Bytes(), &sessRes)
	if sessRes.MediaFileId != mf.ID || sessRes.StreamUrl == "" {
		t.Fatalf("unexpected episode playback session: %+v", sessRes)
	}
	if sessRes.StartSeconds != float32(pos-resumeLeadInSeconds) {
		t.Fatalf("expected resumed StartSeconds=%d, got %v", pos-resumeLeadInSeconds, sessRes.StartSeconds)
	}
	if sessRes.ActualStartSeconds == nil {
		t.Fatalf("expected ActualStartSeconds to be populated for episode playback session")
	}
	if sessRes.SubtitleTrackId == nil || *sessRes.SubtitleTrackId != subID {
		t.Fatalf("expected restored SubtitleTrackId=%d, got %v", subID, sessRes.SubtitleTrackId)
	}

	// from_start: true must start from 0 even with saved progress
	wFromStart := doJSONRequest(t, router, "POST", "/api/episodes/1/playback/session", token, map[string]interface{}{
		"media_file_id": mf.ID,
		"from_start":    true,
		"capabilities": map[string]interface{}{
			"video_codecs":       []string{"vp9"},
			"audio_codecs":       []string{"opus"},
			"max_audio_channels": 2,
		},
	})
	if wFromStart.Code != http.StatusOK {
		t.Fatalf("CreateEpisodePlaybackSession from_start failed: %d %s", wFromStart.Code, wFromStart.Body.String())
	}
	var fsRes PlaybackSessionResponse
	_ = json.Unmarshal(wFromStart.Body.Bytes(), &fsRes)
	if fsRes.StartSeconds != 0 {
		t.Fatalf("expected StartSeconds=0 for from_start=true, got %v", fsRes.StartSeconds)
	}
	_ = ep1ID

	// 7. DeleteShowById
	wDel := doJSONRequest(t, router, "DELETE", "/api/shows/1396", token, nil)
	if wDel.Code != http.StatusNoContent {
		t.Fatalf("DeleteShowById failed: %d %s", wDel.Code, wDel.Body.String())
	}
}
