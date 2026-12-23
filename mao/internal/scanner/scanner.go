package scanner

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"mao/internal/db"
	"mao/internal/mediainfo"
	"mao/internal/tmdb"
)

var SupportedExtensions = map[string]bool{
	".mkv":  true,
	".mp4":  true,
	".avi":  true,
	".mov":  true,
	".m4v":  true,
	".webm": true,
	".ts":   true,
}

func IsSupportedMediaFile(path string) bool {
	ext := strings.ToLower(filepath.Ext(path))
	if !SupportedExtensions[ext] {
		return false
	}
	base := filepath.Base(path)
	if strings.HasPrefix(base, ".") {
		return false // ignore hidden files
	}
	return true
}

type ScanStatus struct {
	IsScanning     bool      `json:"is_scanning"`
	CurrentLibrary string    `json:"current_library,omitempty"`
	FilesFound     int       `json:"files_found"`
	FilesScanned   int       `json:"files_scanned"`
	FilesMatched   int       `json:"files_matched"`
	FilesUnmatched int       `json:"files_unmatched"`
	StartedAt      *time.Time `json:"started_at,omitempty"`
}

type SyncMovieFunc func(ctx context.Context, movieID int) error
type SyncShowFunc func(ctx context.Context, showID int, seasonNumber int) error

type Scanner struct {
	db         *db.DB
	mediaInfo  *mediainfo.Inspector
	tmdbClient *tmdb.Client
	syncMovie  SyncMovieFunc
	syncShow   SyncShowFunc

	mu     sync.RWMutex
	status ScanStatus
}

func NewScanner(database *db.DB, mi *mediainfo.Inspector, tmdb *tmdb.Client, syncMovieFn SyncMovieFunc) *Scanner {
	return &Scanner{
		db:         database,
		mediaInfo:  mi,
		tmdbClient: tmdb,
		syncMovie:  syncMovieFn,
	}
}

func (s *Scanner) SetSyncShowFunc(fn SyncShowFunc) {
	s.syncShow = fn
}

func (s *Scanner) GetStatus() ScanStatus {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.status
}

func (s *Scanner) ScanAllLibraries(ctx context.Context) error {
	return s.ScanAllLibrariesWithOptions(ctx, false)
}

func (s *Scanner) ScanAllLibrariesWithOptions(ctx context.Context, force bool) error {
	s.mu.Lock()
	if s.status.IsScanning {
		s.mu.Unlock()
		return fmt.Errorf("a scan is already in progress")
	}
	now := time.Now()
	s.status = ScanStatus{
		IsScanning: true,
		StartedAt:  &now,
	}
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		s.status.IsScanning = false
		s.mu.Unlock()
	}()

	libs, err := s.db.ListLibraries(ctx)
	if err != nil {
		return fmt.Errorf("failed to list libraries: %w", err)
	}

	for _, lib := range libs {
		if !lib.Enabled {
			continue
		}
		if err := s.scanLibraryDir(ctx, lib, force); err != nil {
			log.Printf("[Scanner] Error scanning library %q (%s): %v", lib.Name, lib.Path, err)
		}
	}

	return nil
}

func (s *Scanner) ScanLibrary(ctx context.Context, libraryID int) error {
	return s.ScanLibraryWithOptions(ctx, libraryID, false)
}

func (s *Scanner) ScanLibraryWithOptions(ctx context.Context, libraryID int, force bool) error {
	lib, err := s.db.GetLibrary(ctx, libraryID)
	if err != nil {
		return err
	}
	if lib == nil {
		return fmt.Errorf("library %d not found", libraryID)
	}

	s.mu.Lock()
	if s.status.IsScanning {
		s.mu.Unlock()
		return fmt.Errorf("a scan is already in progress")
	}
	now := time.Now()
	s.status = ScanStatus{
		IsScanning: true,
		StartedAt:  &now,
	}
	s.mu.Unlock()

	defer func() {
		s.mu.Lock()
		s.status.IsScanning = false
		s.mu.Unlock()
	}()

	return s.scanLibraryDir(ctx, *lib, force)
}

func (s *Scanner) scanLibraryDir(ctx context.Context, lib db.Library, force bool) error {
	s.mu.Lock()
	s.status.CurrentLibrary = lib.Name
	s.mu.Unlock()

	var discoveredFiles []string
	err := filepath.Walk(lib.Path, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil // ignore inaccessible directories
		}
		if !info.IsDir() && IsSupportedMediaFile(path) {
			discoveredFiles = append(discoveredFiles, path)
		}
		return nil
	})
	if err != nil {
		return err
	}

	s.mu.Lock()
	s.status.FilesFound += len(discoveredFiles)
	s.mu.Unlock()

	for _, filePath := range discoveredFiles {
		select {
		case <-ctx.Done():
			return ctx.Err()
		default:
		}

		if err := s.ProcessFileWithOptions(ctx, lib.ID, filePath, force); err != nil {
			log.Printf("[Scanner] Error processing file %q: %v", filePath, err)
		}

		s.mu.Lock()
		s.status.FilesScanned++
		s.mu.Unlock()
	}

	// Prune media_files belonging to this library that no longer exist on disk
	if _, statErr := os.Stat(lib.Path); statErr == nil {
		discoveredSet := make(map[string]struct{}, len(discoveredFiles))
		for _, p := range discoveredFiles {
			discoveredSet[filepath.Clean(p)] = struct{}{}
		}
		if existingPaths, err := s.db.GetMediaFilePathsByLibrary(ctx, lib.ID); err != nil {
			log.Printf("[Scanner] Failed to list existing files for library %d: %v", lib.ID, err)
		} else {
			for _, p := range existingPaths {
				cleanP := filepath.Clean(p)
				if _, ok := discoveredSet[cleanP]; !ok {
					if err := s.db.DeleteMediaFileByPath(ctx, p); err != nil {
						log.Printf("[Scanner] Failed to unlink missing file %q: %v", p, err)
					} else {
						log.Printf("[Scanner] Unlinked missing file %q from library %d", p, lib.ID)
					}
				}
			}
		}
	}

	_ = s.db.UpdateLibraryLastScanned(ctx, lib.ID)
	return nil
}

// ProcessFile inspects mediainfo, parses candidate title/year, strict-matches TMDB, and upserts in DB
func (s *Scanner) ProcessFile(ctx context.Context, libraryID int, filePath string) error {
	return s.ProcessFileWithOptions(ctx, libraryID, filePath, false)
}

func (s *Scanner) ProcessFileWithOptions(ctx context.Context, libraryID int, filePath string, force bool) error {
	cleanPath := filepath.Clean(filePath)
	info, err := os.Stat(cleanPath)
	if err != nil {
		return err
	}

	ext := strings.ToLower(filepath.Ext(cleanPath))
	fileName := filepath.Base(cleanPath)
	fileSize := info.Size()
	modTime := info.ModTime()

	existing, _ := s.db.GetMediaFileByPath(ctx, cleanPath)

	// If file exists, has same size & mod_time, and already has mediainfo, backfill any missing metadata
	if !force && existing != nil && existing.FileSize == fileSize && existing.ModTime.Equal(modTime) && existing.VideoCodec != "" {
		if existing.MatchStatus == "matched" && existing.MovieID != nil && s.syncMovie != nil {
			if cols, err := s.db.GetCollectionsForMovie(ctx, *existing.MovieID); err == nil && len(cols) == 0 {
				_ = s.syncMovie(ctx, *existing.MovieID)
			}
		}
		if existing.ChaptersJSON == "" {
			if chapters := mediainfo.ExtractChapters(ctx, cleanPath); len(chapters) > 0 {
				mediaDir := os.Getenv("MEDIA_DIR")
				if mediaDir == "" {
					mediaDir = "./data/media"
				}
				updatedChapters := mediainfo.ExtractChapterThumbnails(ctx, cleanPath, chapters, mediaDir, existing.ID, false)
				if b, err := json.Marshal(updatedChapters); err == nil {
					_ = s.db.UpdateMediaFileChapters(ctx, existing.ID, string(b))
				}
			}
		}
		if existing.MatchStatus == "matched" || existing.MatchStatus == "ignored" {
			return nil // Up-to-date and already resolved
		}
	}

	// 1. Run MediaInfo to extract stream metadata
	var (
		videoCodec      string
		resolution      string
		resolutionLabel string
		hdrFormat       string
		audioCodec      string
		audioChannels   string
		durationSeconds int
		rawMediaJSON    string
		chaptersJSON    string
	)

	var miSummary *mediainfo.InfoSummary
	if s.mediaInfo != nil {
		miSummary, err = s.mediaInfo.Inspect(ctx, cleanPath)
	}
	if err == nil && miSummary != nil {
		videoCodec = miSummary.VideoCodec
		resolution = miSummary.Resolution
		resolutionLabel = miSummary.ResolutionLabel
		hdrFormat = miSummary.HDRFormat
		audioCodec = miSummary.AudioCodec
		audioChannels = miSummary.AudioChannels
		durationSeconds = miSummary.DurationSeconds
		rawMediaJSON = miSummary.RawJSON
		if len(miSummary.Chapters) > 0 {
			if b, err := json.Marshal(miSummary.Chapters); err == nil {
				chaptersJSON = string(b)
			}
		}
	} else if err != nil {
		log.Printf("[Scanner] MediaInfo failed for %q: %v", cleanPath, err)
	}

	// 2. Parse candidate title/year (and season/episode for TV libraries)
	lib, _ := s.db.GetLibrary(ctx, libraryID)
	isTV := lib != nil && lib.Type == db.LibraryTypeTV

	var parsed ParsedMedia
	if isTV {
		parsed = ParseTVFileName(cleanPath)
	} else {
		parsed = ParseFileName(cleanPath)
	}

	mf := &db.MediaFile{
		LibraryID:       libraryID,
		FilePath:        cleanPath,
		FileName:        fileName,
		FileSize:        fileSize,
		Extension:       strings.TrimPrefix(ext, "."),
		ModTime:         modTime,
		ParsedTitle:     parsed.Title,
		ParsedYear:      parsed.Year,
		ParsedSeason:    parsed.Season,
		ParsedEpisode:   parsed.Episode,
		MediaInfoJSON:   rawMediaJSON,
		VideoCodec:      videoCodec,
		Resolution:      resolution,
		ResolutionLabel: resolutionLabel,
		HDRFormat:       hdrFormat,
		AudioCodec:      audioCodec,
		AudioChannels:   audioChannels,
		DurationSeconds: durationSeconds,
		ChaptersJSON:    chaptersJSON,
	}

	// 3. Match against TMDB
	// If already matched previously, retain existing match
	if isTV {
		if existing != nil && existing.EpisodeID != nil {
			mf.EpisodeID = existing.EpisodeID
			mf.MatchStatus = "matched"
		} else if parsed.Season != nil && parsed.Episode != nil {
			match, matchErr := StrictMatchShow(ctx, s.tmdbClient, parsed)
			if matchErr != nil {
				log.Printf("[Scanner] TMDB TV search error for %q: %v", parsed.Title, matchErr)
			}
			if match != nil && s.syncShow != nil {
				if syncErr := s.syncShow(ctx, match.ShowID, *parsed.Season); syncErr != nil {
					log.Printf("[Scanner] Failed to sync matched show %d (%s) S%02d: %v", match.ShowID, match.Name, *parsed.Season, syncErr)
				} else if ep, epErr := s.db.GetEpisodeByNumber(ctx, match.ShowID, *parsed.Season, *parsed.Episode); epErr == nil && ep != nil {
					mf.EpisodeID = &ep.ID
					mf.MatchStatus = "matched"
					s.mu.Lock()
					s.status.FilesMatched++
					s.mu.Unlock()
				}
			}
			if mf.MatchStatus != "matched" {
				mf.EpisodeID = nil
				mf.MatchStatus = "unmatched"
				s.mu.Lock()
				s.status.FilesUnmatched++
				s.mu.Unlock()
			}
		} else {
			mf.EpisodeID = nil
			mf.MatchStatus = "unmatched"
			s.mu.Lock()
			s.status.FilesUnmatched++
			s.mu.Unlock()
		}
	} else if existing != nil && existing.MovieID != nil {
		if force && s.syncMovie != nil {
			if err := s.syncMovie(ctx, *existing.MovieID); err != nil {
				log.Printf("[Scanner] Failed to re-sync matched movie %d: %v", *existing.MovieID, err)
			}
		}
		mf.MovieID = existing.MovieID
		mf.MatchStatus = "matched"
	} else {
		// Strict match: requires Title and Year match
		match, matchErr := StrictMatch(ctx, s.tmdbClient, parsed)
		if matchErr != nil {
			log.Printf("[Scanner] TMDB search error for %q: %v", parsed.Title, matchErr)
		}

		if match != nil {
			// Trigger movie sync if needed
			if s.syncMovie != nil {
				if err := s.syncMovie(ctx, match.MovieID); err != nil {
					log.Printf("[Scanner] Failed to sync matched movie %d (%s): %v", match.MovieID, match.Title, err)
				}
			}
			mf.MovieID = &match.MovieID
			mf.MatchStatus = "matched"

			s.mu.Lock()
			s.status.FilesMatched++
			s.mu.Unlock()
		} else {
			mf.MovieID = nil
			mf.MatchStatus = "unmatched"

			s.mu.Lock()
			s.status.FilesUnmatched++
			s.mu.Unlock()
		}
	}

	if err := s.db.UpsertMediaFile(ctx, mf); err != nil {
		return err
	}

	if miSummary != nil && len(miSummary.Chapters) > 0 && mf.ID > 0 {
		mediaDir := os.Getenv("MEDIA_DIR")
		if mediaDir == "" {
			mediaDir = "./data/media"
		}
		updatedChapters := mediainfo.ExtractChapterThumbnails(ctx, cleanPath, miSummary.Chapters, mediaDir, mf.ID, force)
		if b, err := json.Marshal(updatedChapters); err == nil {
			_ = s.db.UpdateMediaFileChapters(ctx, mf.ID, string(b))
		}
	}

	return nil
}
