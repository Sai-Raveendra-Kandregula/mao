package tmdb

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

type Client struct {
	token      string
	httpClient *http.Client
}

func NewClient() (*Client, error) {
	token := os.Getenv("TMDB_TOKEN")
	if token == "" {
		return nil, fmt.Errorf("TMDB_TOKEN environment variable is not set")
	}
	return &Client{
		token: token,
		httpClient: &http.Client{
			Timeout: 30 * time.Second,
		},
	}, nil
}

// NewClientWithHTTPClient creates a TMDB client with a custom HTTP client (primarily for testing).
func NewClientWithHTTPClient(token string, httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 30 * time.Second}
	}
	return &Client{
		token:      token,
		httpClient: httpClient,
	}
}

type ReleaseDateItem struct {
	Certification string `json:"certification"`
	ReleaseDate   string `json:"release_date"`
	Type          int    `json:"type"`
}

type ReleaseCountryResult struct {
	Iso31661     string            `json:"iso_3166_1"`
	ReleaseDates []ReleaseDateItem `json:"release_dates"`
}

type ReleaseDatesResponse struct {
	Results []ReleaseCountryResult `json:"results"`
}

type RawMovieDetail struct {
	ID               int                  `json:"id"`
	Title            string               `json:"title"`
	OriginalTitle    string               `json:"original_title"`
	Overview         string               `json:"overview"`
	ReleaseDate      string               `json:"release_date"`
	Runtime          int                  `json:"runtime"`
	Tagline          string               `json:"tagline"`
	Status           string               `json:"status"`
	VoteAverage      float64              `json:"vote_average"`
	VoteCount        int                  `json:"vote_count"`
	PosterPath          string `json:"poster_path"`
	BelongsToCollection *struct {
		ID           int    `json:"id"`
		Name         string `json:"name"`
		PosterPath   string `json:"poster_path"`
		BackdropPath string `json:"backdrop_path"`
	} `json:"belongs_to_collection"`
	BackdropPath     string               `json:"backdrop_path"`
	OriginalLanguage string               `json:"original_language"`
	Genres           []struct {
		ID   int    `json:"id"`
		Name string `json:"name"`
	} `json:"genres"`
	Keywords *struct {
		Keywords []struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		} `json:"keywords"`
	} `json:"keywords"`
	ReleaseDates ReleaseDatesResponse `json:"release_dates"`
}

type RawCastMember struct {
	ID           int     `json:"id"`
	Name         string  `json:"name"`
	OriginalName string  `json:"original_name"`
	Character    string  `json:"character"`
	Order        int     `json:"order"`
	ProfilePath  *string `json:"profile_path"`
	Popularity   float64 `json:"popularity"`
}

type RawCrewMember struct {
	ID           int     `json:"id"`
	Name         string  `json:"name"`
	OriginalName string  `json:"original_name"`
	Department   string  `json:"department"`
	Job          string  `json:"job"`
	ProfilePath  *string `json:"profile_path"`
	Popularity   float64 `json:"popularity"`
}

type RawCreditsResponse struct {
	ID   int             `json:"id"`
	Cast []RawCastMember `json:"cast"`
	Crew []RawCrewMember `json:"crew"`
}

type ImageItem struct {
	FilePath    string  `json:"file_path"`
	Iso6391     *string `json:"iso_639_1"`
	VoteAverage float64 `json:"vote_average"`
}

type RawImagesResponse struct {
	ID        int         `json:"id"`
	Backdrops []ImageItem `json:"backdrops"`
	Logos     []ImageItem `json:"logos"`
	Posters   []ImageItem `json:"posters"`
}

type MovieFetchResult struct {
	Detail   RawMovieDetail
	Credits  RawCreditsResponse
	Images   RawImagesResponse
	LogoPath string
}

func (c *Client) FetchMovieComplete(ctx context.Context, movieID int) (*MovieFetchResult, error) {
	// 1. Fetch details + release dates + keywords
	detailsURL := fmt.Sprintf("https://api.themoviedb.org/3/movie/%d?append_to_response=release_dates,keywords", movieID)
	var detail RawMovieDetail
	if err := c.get(ctx, detailsURL, &detail); err != nil {
		return nil, fmt.Errorf("failed to fetch movie details from TMDB: %w", err)
	}

	// 2. Fetch credits
	creditsURL := fmt.Sprintf("https://api.themoviedb.org/3/movie/%d/credits", movieID)
	var credits RawCreditsResponse
	if err := c.get(ctx, creditsURL, &credits); err != nil {
		return nil, fmt.Errorf("failed to fetch credits from TMDB: %w", err)
	}

	// 3. Fetch images
	imagesURL := fmt.Sprintf("https://api.themoviedb.org/3/movie/%d/images", movieID)
	var images RawImagesResponse
	if err := c.get(ctx, imagesURL, &images); err != nil {
		return nil, fmt.Errorf("failed to fetch images from TMDB: %w", err)
	}

	// Pick the best logo (prioritize original language, then english, then first available; prefer raster over SVG within each tier)
	pickLogo := func(lang string) string {
		var svgFallback string
		for _, logo := range images.Logos {
			if lang != "" && (logo.Iso6391 == nil || !strings.EqualFold(*logo.Iso6391, lang)) {
				continue
			}
			if !strings.HasSuffix(strings.ToLower(logo.FilePath), ".svg") {
				return logo.FilePath
			}
			if svgFallback == "" {
				svgFallback = logo.FilePath
			}
		}
		return svgFallback
	}

	selectedLogoPath := pickLogo(detail.OriginalLanguage)
	if selectedLogoPath == "" {
		selectedLogoPath = pickLogo("en")
	}
	if selectedLogoPath == "" {
		selectedLogoPath = pickLogo("")
	}

	return &MovieFetchResult{
		Detail:   detail,
		Credits:  credits,
		Images:   images,
		LogoPath: selectedLogoPath,
	}, nil
}

// FetchMovieKeywordsAndLanguage fetches only the TMDB keywords and original language for a movie.
func (c *Client) FetchMovieKeywordsAndLanguage(ctx context.Context, movieID int) ([]string, string, error) {
	url := fmt.Sprintf("https://api.themoviedb.org/3/movie/%d?append_to_response=keywords", movieID)
	var detail RawMovieDetail
	if err := c.get(ctx, url, &detail); err != nil {
		return nil, "", err
	}
	keywords := make([]string, 0)
	if detail.Keywords != nil {
		for _, kw := range detail.Keywords.Keywords {
			name := strings.TrimSpace(kw.Name)
			if name != "" {
				keywords = append(keywords, name)
			}
		}
	}
	return keywords, detail.OriginalLanguage, nil
}

func (c *Client) get(ctx context.Context, url string, target interface{}) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}

	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.token)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return fmt.Errorf("not found on TMDB (404)")
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("TMDB returned HTTP %d", resp.StatusCode)
	}

	return json.NewDecoder(resp.Body).Decode(target)
}

func ExtractCertification(detail *RawMovieDetail, countryCode string) (string, string) {
	// Look up preferred country (default "IN", fallback "US" or first available)
	var preferredCountry *ReleaseCountryResult
	for _, res := range detail.ReleaseDates.Results {
		if strings.EqualFold(res.Iso31661, countryCode) {
			preferredCountry = &res
			break
		}
	}
	if preferredCountry == nil {
		for _, res := range detail.ReleaseDates.Results {
			if strings.EqualFold(res.Iso31661, "US") {
				preferredCountry = &res
				break
			}
		}
	}
	if preferredCountry == nil && len(detail.ReleaseDates.Results) > 0 {
		preferredCountry = &detail.ReleaseDates.Results[0]
	}

	if preferredCountry == nil {
		return detail.ReleaseDate, "NR"
	}

	// Find theatrical release (type 3) with non-empty certification, or any non-empty certification
	for _, r := range preferredCountry.ReleaseDates {
		if r.Type == 3 && r.Certification != "" {
			return r.ReleaseDate, r.Certification
		}
	}
	for _, r := range preferredCountry.ReleaseDates {
		if r.Certification != "" {
			return r.ReleaseDate, r.Certification
		}
	}

	return detail.ReleaseDate, "NR"
}

type RawMovieSearchResult struct {
	Page         int                  `json:"page"`
	TotalResults int                  `json:"total_results"`
	TotalPages   int                  `json:"total_pages"`
	Results      []RawMovieSearchItem `json:"results"`
}

type RawMovieSearchItem struct {
	ID            int     `json:"id"`
	Title         string  `json:"title"`
	OriginalTitle string  `json:"original_title"`
	Overview      string  `json:"overview"`
	ReleaseDate   string  `json:"release_date"`
	PosterPath    *string `json:"poster_path"`
	BackdropPath  *string `json:"backdrop_path"`
	VoteAverage   float64 `json:"vote_average"`
	VoteCount     int     `json:"vote_count"`
	Popularity    float64 `json:"popularity"`
}

func (c *Client) SearchMovies(ctx context.Context, query string, year int) ([]RawMovieSearchItem, error) {
	if query == "" {
		return nil, nil
	}

	searchURL := fmt.Sprintf("https://api.themoviedb.org/3/search/movie?query=%s&include_adult=false", url.QueryEscape(query))
	if year > 0 {
		searchURL += fmt.Sprintf("&year=%d", year)
	}

	var res RawMovieSearchResult
	if err := c.get(ctx, searchURL, &res); err != nil {
		return nil, fmt.Errorf("TMDB search failed for %q: %w", query, err)
	}

	return res.Results, nil
}

type RawPersonDetail struct {
	ID                 int     `json:"id"`
	Name               string  `json:"name"`
	Biography          string  `json:"biography"`
	Birthday           *string `json:"birthday"`
	Deathday           *string `json:"deathday"`
	PlaceOfBirth       *string `json:"place_of_birth"`
	KnownForDepartment string  `json:"known_for_department"`
	ProfilePath        *string `json:"profile_path"`
	Popularity         float64 `json:"popularity"`
}

func (c *Client) FetchPerson(ctx context.Context, personID int) (*RawPersonDetail, error) {
	personURL := fmt.Sprintf("https://api.themoviedb.org/3/person/%d", personID)
	var detail RawPersonDetail
	if err := c.get(ctx, personURL, &detail); err != nil {
		return nil, fmt.Errorf("TMDB person fetch failed for %d: %w", personID, err)
	}
	return &detail, nil
}
