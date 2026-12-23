package tmdb

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func TestNewClient(t *testing.T) {
	t.Setenv("TMDB_TOKEN", "")
	if _, err := NewClient(); err == nil {
		t.Fatalf("expected error when TMDB_TOKEN is empty")
	}

	t.Setenv("TMDB_TOKEN", "test-token")
	c, err := NewClient()
	if err != nil || c.token != "test-token" {
		t.Fatalf("expected valid client, got %v, %v", c, err)
	}
}

func TestExtractCertification(t *testing.T) {
	detail := &RawMovieDetail{
		ReleaseDate: "2024-01-01",
		ReleaseDates: ReleaseDatesResponse{
			Results: []ReleaseCountryResult{
				{
					Iso31661: "US",
					ReleaseDates: []ReleaseDateItem{
						{Type: 4, Certification: "PG-13", ReleaseDate: "2024-02-01"},
					},
				},
				{
					Iso31661: "IN",
					ReleaseDates: []ReleaseDateItem{
						{Type: 3, Certification: "UA", ReleaseDate: "2024-01-20"},
					},
				},
			},
		},
	}

	rd, cert := ExtractCertification(detail, "IN")
	if rd != "2024-01-20" || cert != "UA" {
		t.Fatalf("expected IN UA, got %q %q", rd, cert)
	}

	rd, cert = ExtractCertification(detail, "FR")
	if rd != "2024-02-01" || cert != "PG-13" {
		t.Fatalf("expected US fallback PG-13, got %q %q", rd, cert)
	}

	emptyDetail := &RawMovieDetail{ReleaseDate: "2020-05-05"}
	rd, cert = ExtractCertification(emptyDetail, "IN")
	if rd != "2020-05-05" || cert != "NR" {
		t.Fatalf("expected NR fallback, got %q %q", rd, cert)
	}
}

func TestClientSearchAndFetchPerson(t *testing.T) {
	c := &Client{
		token: "tok",
		httpClient: &http.Client{
			Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
				if req.Header.Get("Authorization") != "Bearer tok" {
					t.Fatalf("missing bearer token header")
				}
				switch {
				case strings.Contains(req.URL.Path, "/search/movie"):
					return &http.Response{
						StatusCode: http.StatusOK,
						Body:       io.NopCloser(strings.NewReader(`{"page":1,"total_results":1,"results":[{"id":157336,"title":"Interstellar"}]}`)),
						Header:     make(http.Header),
					}, nil
				case strings.Contains(req.URL.Path, "/person/525"):
					return &http.Response{
						StatusCode: http.StatusOK,
						Body:       io.NopCloser(strings.NewReader(`{"id":525,"name":"Christopher Nolan"}`)),
						Header:     make(http.Header),
					}, nil
				case strings.Contains(req.URL.Path, "/person/404"):
					return &http.Response{
						StatusCode: http.StatusNotFound,
						Body:       io.NopCloser(strings.NewReader(`{}`)),
						Header:     make(http.Header),
					}, nil
				default:
					return &http.Response{
						StatusCode: http.StatusInternalServerError,
						Body:       io.NopCloser(strings.NewReader(`{}`)),
						Header:     make(http.Header),
					}, nil
				}
			}),
		},
	}

	// Empty query short-circuits
	emptyRes, err := c.SearchMovies(context.Background(), "", 0)
	if err != nil || emptyRes != nil {
		t.Fatalf("expected nil on empty query, got %v, %v", emptyRes, err)
	}

	movies, err := c.SearchMovies(context.Background(), "Interstellar", 2014)
	if err != nil || len(movies) != 1 || movies[0].Title != "Interstellar" {
		t.Fatalf("unexpected search results: %+v, err=%v", movies, err)
	}

	person, err := c.FetchPerson(context.Background(), 525)
	if err != nil || person.Name != "Christopher Nolan" {
		t.Fatalf("unexpected person: %+v, err=%v", person, err)
	}

	if _, err := c.FetchPerson(context.Background(), 404); err == nil {
		t.Fatalf("expected 404 error")
	}
	if _, err := c.FetchPerson(context.Background(), 500); err == nil {
		t.Fatalf("expected 500 error")
	}
}

func TestClientFetchMovieCompleteAndKeywords(t *testing.T) {
	c := &Client{
		token: "tok",
		httpClient: &http.Client{
			Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
				switch {
				case strings.HasSuffix(req.URL.Path, "/movie/550/credits"):
					return &http.Response{
						StatusCode: http.StatusOK,
						Body:       io.NopCloser(strings.NewReader(`{"id":550,"cast":[{"id":1,"name":"Ed"}],"crew":[]}`)),
						Header:     make(http.Header),
					}, nil
				case strings.HasSuffix(req.URL.Path, "/movie/550/images"):
					return &http.Response{
						StatusCode: http.StatusOK,
						Body:       io.NopCloser(strings.NewReader(`{"id":550,"logos":[{"file_path":"/logo.svg","iso_639_1":"en"},{"file_path":"/logo.png","iso_639_1":"en"}]}`)),
						Header:     make(http.Header),
					}, nil
				case strings.HasSuffix(req.URL.Path, "/movie/550"):
					return &http.Response{
						StatusCode: http.StatusOK,
						Body:       io.NopCloser(strings.NewReader(`{"id":550,"title":"Fight Club","original_language":"en","keywords":{"keywords":[{"id":1,"name":"twist"},{"id":2,"name":" "}]}}`)),
						Header:     make(http.Header),
					}, nil
				default:
					return &http.Response{
						StatusCode: http.StatusNotFound,
						Body:       io.NopCloser(strings.NewReader(`{}`)),
						Header:     make(http.Header),
					}, nil
				}
			}),
		},
	}

	res, err := c.FetchMovieComplete(context.Background(), 550)
	if err != nil {
		t.Fatalf("FetchMovieComplete failed: %v", err)
	}
	if res.Detail.Title != "Fight Club" || res.LogoPath != "/logo.png" || len(res.Credits.Cast) != 1 {
		t.Fatalf("unexpected FetchMovieComplete result: %+v", res)
	}

	kws, lang, err := c.FetchMovieKeywordsAndLanguage(context.Background(), 550)
	if err != nil || lang != "en" || len(kws) != 1 || kws[0] != "twist" {
		t.Fatalf("unexpected keywords/lang: %v %q %v", kws, lang, err)
	}

	if _, err := c.FetchMovieComplete(context.Background(), 999); err == nil {
		t.Fatalf("expected error for missing movie")
	}
}
