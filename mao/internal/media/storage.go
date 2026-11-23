package media

import (
	"context"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/image/draw"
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

// GenerateThumbnail resizes an image from srcPath and saves it as JPEG to destPath with the target width, preserving aspect ratio.
func (s *Storage) GenerateThumbnail(srcPath string, destPath string, targetWidth int) error {
	srcFile, err := os.Open(srcPath)
	if err != nil {
		return fmt.Errorf("failed to open source image: %w", err)
	}
	defer srcFile.Close()

	src, _, err := image.Decode(srcFile)
	if err != nil {
		return fmt.Errorf("failed to decode source image: %w", err)
	}

	bounds := src.Bounds()
	srcWidth := bounds.Dx()
	srcHeight := bounds.Dy()
	if srcWidth <= 0 || srcHeight <= 0 {
		return fmt.Errorf("invalid source image dimensions")
	}

	if targetWidth <= 0 || targetWidth >= srcWidth {
		targetWidth = srcWidth
	}
	targetHeight := int(float64(targetWidth) / float64(srcWidth) * float64(srcHeight))
	if targetHeight <= 0 {
		targetHeight = 1
	}

	dst := image.NewRGBA(image.Rect(0, 0, targetWidth, targetHeight))
	draw.BiLinear.Scale(dst, dst.Bounds(), src, bounds, draw.Over, nil)

	tempPath := destPath + ".tmp"
	outFile, err := os.Create(tempPath)
	if err != nil {
		return fmt.Errorf("failed to create temp thumbnail file: %w", err)
	}

	if err := jpeg.Encode(outFile, dst, &jpeg.Options{Quality: 82}); err != nil {
		outFile.Close()
		_ = os.Remove(tempPath)
		return fmt.Errorf("failed to encode thumbnail jpeg: %w", err)
	}
	outFile.Close()

	if err := os.Rename(tempPath, destPath); err != nil {
		_ = os.Remove(tempPath)
		return fmt.Errorf("failed to finalize thumbnail file: %w", err)
	}

	return nil
}

// EnsurePosterThumbnail ensures a 342px width thumbnail exists for a movie poster.
// If poster_thumb.jpg exists, it returns its relative URL.
// If missing but poster.jpg exists, it generates poster_thumb.jpg on the fly and returns its relative URL.
func (s *Storage) EnsurePosterThumbnail(movieID int) (string, error) {
	movieDir := filepath.Join(s.baseDir, fmt.Sprintf("%d", movieID))
	thumbPath := filepath.Join(movieDir, "poster_thumb.jpg")
	if fi, err := os.Stat(thumbPath); err == nil && fi.Size() > 0 {
		return fmt.Sprintf("/images/%d/poster_thumb.jpg", movieID), nil
	}

	posterPath := filepath.Join(movieDir, "poster.jpg")
	if fi, err := os.Stat(posterPath); err == nil && fi.Size() > 0 {
		if err := s.GenerateThumbnail(posterPath, thumbPath, 342); err == nil {
			return fmt.Sprintf("/images/%d/poster_thumb.jpg", movieID), nil
		}
	}

	return "", nil
}

// SaveMovieImage downloads a movie-specific asset to baseDir/{movieID}/{fileName}.
// Returns "/images/{movieID}/{fileName}".
func (s *Storage) SaveMovieImage(ctx context.Context, fullURL string, movieID int, fileName string) (string, error) {
	url, err := s.SaveImage(ctx, fullURL, fmt.Sprintf("%d/%s", movieID, fileName))
	if err != nil {
		return "", err
	}

	// If this was poster.jpg, automatically generate poster_thumb.jpg (342px width)
	if fileName == "poster.jpg" {
		movieDir := filepath.Join(s.baseDir, fmt.Sprintf("%d", movieID))
		posterPath := filepath.Join(movieDir, "poster.jpg")
		thumbPath := filepath.Join(movieDir, "poster_thumb.jpg")
		_ = s.GenerateThumbnail(posterPath, thumbPath, 342)
	}

	return url, nil
}

// SaveImageFromURL is a convenience wrapper for backwards compatibility with existing movie image calls.
func (s *Storage) SaveImageFromURL(ctx context.Context, fullURL string, movieID int, fileName string) (string, error) {
	return s.SaveMovieImage(ctx, fullURL, movieID, fileName)
}
