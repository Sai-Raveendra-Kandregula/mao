package scanner

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mao/internal/db"
	"mao/internal/tmdb"
)

type rewriteTMDBTransport struct {
	baseURL string
	rt      http.RoundTripper
}

func (t *rewriteTMDBTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	newURL := strings.Replace(clone.URL.String(), "https://api.themoviedb.org", t.baseURL, 1)
	parsed, err := clone.URL.Parse(newURL)
	if err != nil {
		return nil, err
	}
	clone.URL = parsed
	return t.rt.RoundTrip(clone)
}

func TestParseTVEpisode(t *testing.T) {
	cases := []struct {
		path    string
		title   string
		year    int
		season  int
		episode int
	}{
		{
			path:    "/tv/Breaking Bad (2008)/Season 01/Breaking.Bad.S01E01.1080p.WEB-DL.mkv",
			title:   "Breaking Bad",
			year:    2008,
			season:  1,
			episode: 1,
		},
		{
			path:    "/tv/The Bear/Season 2/The.Bear.S02E06.Fishes.2160p.mkv",
			title:   "The Bear",
			year:    0,
			season:  2,
			episode: 6,
		},
		{
			path:    "/tv/Severance (2022)/S01E09.mkv",
			title:   "Severance",
			year:    2022,
			season:  1,
			episode: 9,
		},
		{
			path:    "/tv/House of the Dragon/Season 1/1x03.mkv",
			title:   "House of the Dragon",
			year:    0,
			season:  1,
			episode: 3,
		},
		{
			path:    "/tv/Andor (2022)/Season 01/Episode 04.mkv",
			title:   "Andor",
			year:    2022,
			season:  1,
			episode: 4,
		},
		{
			path:    "/tv/Breaking_Bad_S01E05_720p.mkv",
			title:   "Breaking Bad",
			year:    0,
			season:  1,
			episode: 5,
		},
		{
			path:    "/tv/The Bear/Season 02 (2023)/06 - Fishes.mkv",
			title:   "The Bear",
			year:    0,
			season:  2,
			episode: 6,
		},
		{
			path:    "/tv/Severance/Season 1/E03.mkv",
			title:   "Severance",
			year:    0,
			season:  1,
			episode: 3,
		},
		{
			path:    "/tv/[SubsPlease] Frieren - S01E01 [1080p][HEVC].mkv",
			title:   "Frieren",
			year:    0,
			season:  1,
			episode: 1,
		},
		{
			path:    "/tv/Breaking Bad [tmdbid-1396] (2008)/Season 01/[Group].S01E02.[1080p].mkv",
			title:   "Breaking Bad",
			year:    2008,
			season:  1,
			episode: 2,
		},
		{
			path:    "/DATA/Shows/Anime/Attack on Titan/Shingeki no Kyojin S01 1080p BDRip 10 bits x265-EMBER/S01E01- To You, in 2000 Years [14197707].mkv",
			title:   "Shingeki no Kyojin",
			year:    0,
			season:  1,
			episode: 1,
		},
		{
			path:    "/DATA/Shows/Anime/Attack on Titan/Shingeki no Kyojin S03P01 1080p BDRip 10 bits x265-EMBER/S03E01- Smoke Signal [FAC2D1C7].mkv",
			title:   "Shingeki no Kyojin",
			year:    0,
			season:  3,
			episode: 1,
		},
		{
			path:    "/DATA/Shows/Anime/Attack on Titan/Shingeki no Kyojin S04P02 1080p BDRip 10 bits x265-JUDAS/[Judas] Shingeki no Kyojin - S04E17.mkv",
			title:   "Shingeki no Kyojin",
			year:    0,
			season:  4,
			episode: 17,
		},
	}

	for _, tc := range cases {
		got := ParseTVFileName(tc.path)
		if got.Title != tc.title {
			t.Errorf("%s: expected title %q, got %q", tc.path, tc.title, got.Title)
		}
		gotYear := 0
		if got.Year != nil {
			gotYear = *got.Year
		}
		if gotYear != tc.year {
			t.Errorf("%s: expected year %d, got %d", tc.path, tc.year, gotYear)
		}
		if got.Season == nil || *got.Season != tc.season {
			t.Errorf("%s: expected season %d, got %v", tc.path, tc.season, got.Season)
		}
		if got.Episode == nil || *got.Episode != tc.episode {
			t.Errorf("%s: expected episode %d, got %v", tc.path, tc.episode, got.Episode)
		}
	}
}

func TestStrictMatchShowAndScannerTVLibrary(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if strings.HasPrefix(r.URL.Path, "/3/search/tv") {
			q := r.URL.Query().Get("query")
			if strings.EqualFold(q, "Breaking Bad") {
				_, _ = w.Write([]byte(`{"results":[{"id":1396,"name":"Breaking Bad","original_name":"Breaking Bad","first_air_date":"2008-01-20"}]}`))
				return
			}
			_, _ = w.Write([]byte(`{"results":[]}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	tmdbClient := tmdb.NewClientWithHTTPClient("test-token", &http.Client{
		Transport: &rewriteTMDBTransport{baseURL: srv.URL, rt: http.DefaultTransport},
	})

	ctx := context.Background()
	database, err := db.Open(filepath.Join(t.TempDir(), "scanner-tv.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	defer database.Close()

	tvDir := t.TempDir()
	epDir := filepath.Join(tvDir, "Breaking Bad (2008)", "Season 01")
	if err := os.MkdirAll(epDir, 0o755); err != nil {
		t.Fatalf("MkdirAll failed: %v", err)
	}
	epFile := filepath.Join(epDir, "Breaking.Bad.S01E01.mkv")
	if err := os.WriteFile(epFile, []byte("fake-mkv"), 0o644); err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}
	unmatchedFile := filepath.Join(tvDir, "Unknown.Show.S01E02.mkv")
	if err := os.WriteFile(unmatchedFile, []byte("fake-mkv-2"), 0o644); err != nil {
		t.Fatalf("WriteFile unmatched failed: %v", err)
	}

	lib, err := database.CreateLibraryWithType(ctx, "TV", tvDir, db.LibraryTypeTV)
	if err != nil {
		t.Fatalf("CreateLibraryWithType failed: %v", err)
	}

	s := NewScanner(database, nil, tmdbClient, nil)
	s.SetSyncShowFunc(func(ctx context.Context, showID int, seasonNumber int) error {
		if err := database.UpsertShow(ctx, showID, json.RawMessage(`{"id":1396,"name":"Breaking Bad","first_air_date":"2008-01-20"}`)); err != nil {
			return err
		}
		sID, err := database.UpsertSeason(ctx, &db.Season{ShowID: showID, SeasonNumber: seasonNumber, Name: "Season 1"})
		if err != nil {
			return err
		}
		_, err = database.UpsertEpisode(ctx, &db.Episode{
			ShowID:        showID,
			SeasonID:      sID,
			SeasonNumber:  seasonNumber,
			EpisodeNumber: 1,
			Name:          "Pilot",
		})
		return err
	})

	if err := s.ScanLibrary(ctx, lib.ID); err != nil {
		t.Fatalf("ScanLibrary failed: %v", err)
	}

	mf, err := database.GetMediaFileByPath(ctx, epFile)
	if err != nil || mf == nil {
		t.Fatalf("GetMediaFileByPath epFile failed: %+v, err=%v", mf, err)
	}
	if mf.MatchStatus != "matched" || mf.EpisodeID == nil || mf.ParsedSeason == nil || *mf.ParsedSeason != 1 || mf.ParsedEpisode == nil || *mf.ParsedEpisode != 1 {
		t.Fatalf("unexpected matched TV media_file: %+v", mf)
	}

	umf, err := database.GetMediaFileByPath(ctx, unmatchedFile)
	if err != nil || umf == nil {
		t.Fatalf("GetMediaFileByPath unmatchedFile failed: %+v, err=%v", umf, err)
	}
	if umf.MatchStatus != "unmatched" || umf.EpisodeID != nil || umf.ParsedSeason == nil || *umf.ParsedSeason != 1 || umf.ParsedEpisode == nil || *umf.ParsedEpisode != 2 {
		t.Fatalf("unexpected unmatched TV media_file: %+v", umf)
	}
}

func TestStrictMatchShowFallsBackToAncestorShowFolder(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if strings.HasPrefix(r.URL.Path, "/3/search/tv") {
			q := r.URL.Query().Get("query")
			if strings.EqualFold(q, "Shingeki no Kyojin") || strings.EqualFold(q, "Attack on Titan") {
				_, _ = w.Write([]byte(`{"results":[{"id":1429,"name":"Attack on Titan","original_name":"進撃の巨人","first_air_date":"2013-04-07"}]}`))
				return
			}
			_, _ = w.Write([]byte(`{"results":[]}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	tmdbClient := tmdb.NewClientWithHTTPClient("test-token", &http.Client{
		Transport: &rewriteTMDBTransport{baseURL: srv.URL, rt: http.DefaultTransport},
	})

	parsed := ParseTVFileName("/DATA/Shows/Anime/Attack on Titan/Shingeki no Kyojin S01 1080p BDRip 10 bits x265-EMBER/S01E01- To You, in 2000 Years [14197707].mkv")
	match, err := StrictMatchShow(context.Background(), tmdbClient, parsed)
	if err != nil {
		t.Fatalf("StrictMatchShow failed: %v", err)
	}
	if match == nil || match.ShowID != 1429 || match.Name != "Attack on Titan" {
		t.Fatalf("expected Attack on Titan (1429) via ancestor fallback, got %+v", match)
	}
}
