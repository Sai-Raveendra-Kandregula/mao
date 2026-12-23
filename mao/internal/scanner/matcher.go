package scanner

import (
	"context"
	"strconv"

	"mao/internal/tmdb"
)

type MatchResult struct {
	MovieID    int     `json:"movie_id"`
	Title      string  `json:"title"`
	Year       int     `json:"year"`
	Confidence float64 `json:"confidence"`
}

// StrictMatch searches TMDB and returns a match ONLY if both Title AND Year match strictly.
func StrictMatch(ctx context.Context, client *tmdb.Client, parsed ParsedMedia) (*MatchResult, error) {
	if client == nil || parsed.Title == "" || parsed.Year == nil || *parsed.Year <= 0 {
		return nil, nil // Cannot strict match without title and year
	}

	results, err := client.SearchMovies(ctx, parsed.Title, *parsed.Year)
	if err != nil {
		return nil, err
	}

	normParsed := NormalizeTitle(parsed.Title)
	targetYear := *parsed.Year

	for _, item := range results {
		// Extract year from release date "YYYY-MM-DD"
		var itemYear int
		if len(item.ReleaseDate) >= 4 {
			itemYear, _ = strconv.Atoi(item.ReleaseDate[:4])
		}

		if itemYear != targetYear {
			continue
		}

		normTitle := NormalizeTitle(item.Title)
		normOriginal := NormalizeTitle(item.OriginalTitle)

		if normTitle == normParsed || normOriginal == normParsed {
			return &MatchResult{
				MovieID:    item.ID,
				Title:      item.Title,
				Year:       itemYear,
				Confidence: 1.0,
			}, nil
		}
	}

	return nil, nil
}

type ShowMatchResult struct {
	ShowID     int     `json:"show_id"`
	Name       string  `json:"name"`
	Year       int     `json:"year"`
	Confidence float64 `json:"confidence"`
}

// StrictMatchShow searches TMDB TV shows and matches on normalized show name (and year when available,
// falling back to year-less exact title match and ancestor folder AltTitles).
func StrictMatchShow(ctx context.Context, client *tmdb.Client, parsed ParsedMedia) (*ShowMatchResult, error) {
	if client == nil || parsed.Title == "" {
		return nil, nil
	}

	searchTitle := func(title string, year int) (*ShowMatchResult, error) {
		normParsed := NormalizeTitle(title)
		findMatch := func(results []tmdb.RawShowSearchItem, targetYear int) *ShowMatchResult {
			for _, item := range results {
				var itemYear int
				if len(item.FirstAirDate) >= 4 {
					itemYear, _ = strconv.Atoi(item.FirstAirDate[:4])
				}
				if targetYear > 0 && itemYear != targetYear {
					continue
				}
				if NormalizeTitle(item.Name) == normParsed || NormalizeTitle(item.OriginalName) == normParsed {
					return &ShowMatchResult{
						ShowID:     item.ID,
						Name:       item.Name,
						Year:       itemYear,
						Confidence: 1.0,
					}
				}
			}
			return nil
		}

		if year > 0 {
			results, err := client.SearchShows(ctx, title, year)
			if err != nil {
				return nil, err
			}
			if m := findMatch(results, year); m != nil {
				return m, nil
			}
		}

		results, err := client.SearchShows(ctx, title, 0)
		if err != nil {
			return nil, err
		}
		return findMatch(results, 0), nil
	}

	year := 0
	if parsed.Year != nil && *parsed.Year > 0 {
		year = *parsed.Year
	}

	if m, err := searchTitle(parsed.Title, year); err != nil || m != nil {
		return m, err
	}
	for _, alt := range parsed.AltTitles {
		if m, err := searchTitle(alt, year); err != nil || m != nil {
			return m, err
		}
	}
	return nil, nil
}
