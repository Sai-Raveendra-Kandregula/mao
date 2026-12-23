package tmdb

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type rewriteHostTransport struct {
	baseURL string
	rt      http.RoundTripper
}

func (t *rewriteHostTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	clone := req.Clone(req.Context())
	newURL := strings.Replace(clone.URL.String(), "https://api.themoviedb.org", t.baseURL, 1)
	parsed, err := clone.URL.Parse(newURL)
	if err != nil {
		return nil, err
	}
	clone.URL = parsed
	return t.rt.RoundTrip(clone)
}

func TestTMDBTVClientEndpoints(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.HasPrefix(r.URL.Path, "/3/search/tv"):
			_, _ = w.Write([]byte(`{"results":[{"id":1396,"name":"Breaking Bad","original_name":"Breaking Bad","first_air_date":"2008-01-20","overview":"Chem teacher"}]}`))
		case r.URL.Path == "/3/tv/1396":
			_, _ = w.Write([]byte(`{"id":1396,"name":"Breaking Bad","original_name":"Breaking Bad","first_air_date":"2008-01-20","overview":"Chem teacher","number_of_seasons":5,"number_of_episodes":62,"seasons":[{"id":3572,"season_number":1,"name":"Season 1","episode_count":7}]}`))
		case r.URL.Path == "/3/tv/1396/credits":
			_, _ = w.Write([]byte(`{"id":1396,"cast":[{"id":17419,"name":"Bryan Cranston","character":"Walter White"}],"crew":[]}`))
		case r.URL.Path == "/3/tv/1396/images":
			_, _ = w.Write([]byte(`{"id":1396,"backdrops":[],"logos":[{"file_path":"/bb-logo.png"}],"posters":[]}`))
		case r.URL.Path == "/3/tv/1396/season/1":
			_, _ = w.Write([]byte(`{"id":3572,"season_number":1,"name":"Season 1","air_date":"2008-01-20","episodes":[{"id":62085,"season_number":1,"episode_number":1,"name":"Pilot","overview":"Walter White diagnoses cancer","still_path":"/pilot.jpg","air_date":"2008-01-20","runtime":58}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client := NewClientWithHTTPClient("test-token", &http.Client{
		Transport: &rewriteHostTransport{baseURL: srv.URL, rt: http.DefaultTransport},
	})

	ctx := context.Background()
	results, err := client.SearchShows(ctx, "Breaking Bad", 2008)
	if err != nil || len(results) != 1 || results[0].ID != 1396 {
		t.Fatalf("SearchShows failed: %+v, err=%v", results, err)
	}

	show, err := client.FetchShowComplete(ctx, 1396)
	if err != nil || show.Detail.Name != "Breaking Bad" || len(show.Credits.Cast) != 1 || show.LogoPath != "/bb-logo.png" {
		t.Fatalf("FetchShowComplete failed: %+v, err=%v", show, err)
	}

	season, err := client.FetchSeason(ctx, 1396, 1)
	if err != nil || season.SeasonNumber != 1 || len(season.Episodes) != 1 || season.Episodes[0].Name != "Pilot" {
		t.Fatalf("FetchSeason failed: %+v, err=%v", season, err)
	}
}
