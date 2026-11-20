package media

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type Storage struct {
	baseDir    string
	httpClient *http.Client
}

func NewStorage(baseDir string) (*Storage, error) {
	if err := os.MkdirAll(baseDir, 0755); err != nil {
		return nil, fmt.Errorf("failed to create media base directory: %w", err)
	}
	return &Storage{
		baseDir: baseDir,
		httpClient: &http.Client{
			Timeout: 30 * time.Second,
		},
	}, nil
}

// SaveImage downloads an image from fullURL and saves it to baseDir/{subPath}.
// subPath can be e.g. "cast/819.jpg", "crew/7467.jpg", or "550/poster.jpg".
// Returns the served relative URL: "/images/{subPath}".
func (s *Storage) SaveImage(ctx context.Context, fullURL string, subPath string) (string, error) {
	if fullURL == "" || subPath == "" {
		return "", nil
	}

	cleanSubPath := filepath.Clean(subPath)
	destPath := filepath.Join(s.baseDir, cleanSubPath)

	// If file already exists with non-zero size, return immediately (deduplicated caching)
	if fi, err := os.Stat(destPath); err == nil && fi.Size() > 0 {
		return "/images/" + strings.TrimPrefix(filepath.ToSlash(cleanSubPath), "/"), nil
	}

	if err := os.MkdirAll(filepath.Dir(destPath), 0755); err != nil {
		return "", fmt.Errorf("failed to create directory for image %s: %w", subPath, err)
	}

	tempPath := destPath + ".tmp"

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fullURL, nil)
	if err != nil {
		return "", fmt.Errorf("failed to create image request: %w", err)
	}

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to fetch image: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("image request failed with status %d", resp.StatusCode)
	}

	out, err := os.Create(tempPath)
	if err != nil {
		return "", fmt.Errorf("failed to create temp image file: %w", err)
	}

	if _, err := io.Copy(out, resp.Body); err != nil {
		out.Close()
		_ = os.Remove(tempPath)
		return "", fmt.Errorf("failed to write image content: %w", err)
	}
	out.Close()

	if err := os.Rename(tempPath, destPath); err != nil {
		_ = os.Remove(tempPath)
		return "", fmt.Errorf("failed to finalize image file: %w", err)
	}

	return "/images/" + strings.TrimPrefix(filepath.ToSlash(cleanSubPath), "/"), nil
}

// SaveMovieImage downloads a movie-specific asset to baseDir/{movieID}/{fileName}.
// Returns "/images/{movieID}/{fileName}".
func (s *Storage) SaveMovieImage(ctx context.Context, fullURL string, movieID int, fileName string) (string, error) {
	return s.SaveImage(ctx, fullURL, fmt.Sprintf("%d/%s", movieID, fileName))
}

// SaveImageFromURL is a convenience wrapper for backwards compatibility with existing movie image calls.
func (s *Storage) SaveImageFromURL(ctx context.Context, fullURL string, movieID int, fileName string) (string, error) {
	return s.SaveMovieImage(ctx, fullURL, movieID, fileName)
}
