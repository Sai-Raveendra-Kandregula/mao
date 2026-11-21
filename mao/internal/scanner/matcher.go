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
