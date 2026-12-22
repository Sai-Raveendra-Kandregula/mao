package api

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	ginmiddleware "github.com/oapi-codegen/gin-middleware"

	"mao/internal/db"
	"mao/internal/media"
	"mao/internal/mediainfo"
	"mao/internal/recommendations"
	"mao/internal/scanner"
	"mao/internal/stream"
	"mao/internal/tmdb"
)

type Server struct {
	db         *db.DB
	mediaStore *media.Storage
	tmdbClient *tmdb.Client
	scanner    *scanner.Scanner
	watcher    *scanner.Watcher
	streamMgr  *stream.Manager
}

func NewServer(database *db.DB, mediaStore *media.Storage, tmdbClient *tmdb.Client) *Server {
	mgr := stream.NewManager()
	mgr.SetProgressCallback(func(ctx context.Context, profileID, movieID, mediaFileID int, audioTrackID, subTrackID *int, positionSeconds, durationSeconds int) {
		var mfIDPtr *int
		if mediaFileID > 0 {
			mfIDPtr = &mediaFileID
		}
		completed := database.IsWatchCompleted(ctx, mfIDPtr, positionSeconds, durationSeconds)
		_ = database.SaveWatchProgress(ctx, profileID, movieID, mfIDPtr, audioTrackID, subTrackID, positionSeconds, durationSeconds, completed)
	})
	s := &Server{
		db:         database,
		mediaStore: mediaStore,
		tmdbClient: tmdbClient,
		streamMgr:  mgr,
	}
	if tmdbClient != nil && mediaStore != nil {
		go s.BackfillMissingKeywords(context.Background())
	}
	return s
}

func (s *Server) SetScannerAndWatcher(sc *scanner.Scanner, w *scanner.Watcher) {
	s.scanner = sc
	s.watcher = w
}

// ----------------------------------------------------------------------------
// Library Handlers
// ----------------------------------------------------------------------------

func (s *Server) GetLibraries(c *gin.Context) {
	libs, err := s.db.ListLibraries(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to list libraries",
			Details: ptr(err.Error()),
		})
		return
	}

	res := make([]Library, 0, len(libs))
	for _, l := range libs {
		var lastScannedStr *string
		if l.LastScannedAt != nil {
			sVal := l.LastScannedAt.UTC().Format(time.RFC3339)
			lastScannedStr = &sVal
		}
		res = append(res, Library{
			Id:            l.ID,
			Name:          l.Name,
			Path:          l.Path,
			Enabled:       l.Enabled,
			LastScannedAt: lastScannedStr,
		})
	}
	c.JSON(http.StatusOK, res)
}

func (s *Server) CreateLibrary(c *gin.Context) {
	var req CreateLibraryRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{
			Error:   "Invalid request payload",
			Details: ptr(err.Error()),
		})
		return
	}

	cleanPath := strings.TrimSpace(req.Path)
	if cleanPath == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{
			Error: "Path cannot be empty",
		})
		return
	}

	fi, err := os.Stat(cleanPath)
	if err != nil || !fi.IsDir() {
		c.JSON(http.StatusBadRequest, ErrorResponse{
			Error:   fmt.Sprintf("Directory does not exist or is not accessible: %s", cleanPath),
			Details: ptr("Please ensure the path exists inside the backend container environment."),
		})
		return
	}

	lib, err := s.db.CreateLibrary(c.Request.Context(), req.Name, cleanPath)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to save library to database",
			Details: ptr(err.Error()),
		})
		return
	}

	if s.watcher != nil {
		_ = s.watcher.AddPath(lib.ID, lib.Path)
	}

	// Trigger initial background scan
	if s.scanner != nil {
		go func() {
			_ = s.scanner.ScanLibrary(context.Background(), lib.ID)
		}()
	}

	c.JSON(http.StatusCreated, Library{
		Id:      lib.ID,
		Name:    lib.Name,
		Path:    lib.Path,
		Enabled: lib.Enabled,
	})
}

func (s *Server) DeleteLibrary(c *gin.Context, id int) {
	lib, err := s.db.GetLibrary(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Database error retrieving library",
			Details: ptr(err.Error()),
		})
		return
	}
	if lib == nil {
		c.Status(http.StatusNoContent)
		return
	}

	if s.watcher != nil {
		s.watcher.RemovePath(lib.Path)
	}

	if err := s.db.DeleteLibrary(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to delete library",
			Details: ptr(err.Error()),
		})
		return
	}

	c.Status(http.StatusNoContent)
}

func (s *Server) TriggerLibraryScan(c *gin.Context) {
	if s.scanner == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error: "Scanner service not initialized",
		})
		return
	}

	status := s.scanner.GetStatus()
	if status.IsScanning {
		c.JSON(http.StatusConflict, ErrorResponse{
			Error: "A library scan is already in progress",
		})
		return
	}

	var req struct {
		LibraryID *int  `json:"library_id,omitempty"`
		Force     *bool `json:"force,omitempty"`
	}
	_ = c.ShouldBindJSON(&req)
	force := req.Force != nil && *req.Force

	go func() {
		if req.LibraryID != nil && *req.LibraryID > 0 {
			_ = s.scanner.ScanLibraryWithOptions(context.Background(), *req.LibraryID, force)
		} else {
			_ = s.scanner.ScanAllLibrariesWithOptions(context.Background(), force)
		}
	}()

	c.JSON(http.StatusAccepted, ScanStatusResponse{
		IsScanning:     true,
		FilesFound:     status.FilesFound,
		FilesScanned:   status.FilesScanned,
		FilesMatched:   status.FilesMatched,
		FilesUnmatched: status.FilesUnmatched,
	})
}

func (s *Server) GetScanStatus(c *gin.Context) {
	_, unmatchedCount, _ := s.db.GetUnmatchedMediaFiles(c.Request.Context(), 1, 0)
	if s.scanner == nil {
		c.JSON(http.StatusOK, ScanStatusResponse{
			IsScanning:     false,
			UnmatchedCount: unmatchedCount,
		})
		return
	}

	st := s.scanner.GetStatus()
	var startedAtStr *string
	if st.StartedAt != nil {
		sVal := st.StartedAt.UTC().Format(time.RFC3339)
		startedAtStr = &sVal
	}

	c.JSON(http.StatusOK, ScanStatusResponse{
		IsScanning:     st.IsScanning,
		CurrentLibrary: ptrOrNil(st.CurrentLibrary),
		FilesFound:     st.FilesFound,
		FilesScanned:   st.FilesScanned,
		FilesMatched:   st.FilesMatched,
		FilesUnmatched: st.FilesUnmatched,
		UnmatchedCount: unmatchedCount,
		StartedAt:      startedAtStr,
	})
}

// ----------------------------------------------------------------------------
// Media Files & Unmatched Media Handlers
// ----------------------------------------------------------------------------

func (s *Server) GetUnmatchedMedia(c *gin.Context, params GetUnmatchedMediaParams) {
	limit := 50
	if params.Limit != nil && *params.Limit > 0 {
		limit = *params.Limit
	}
	offset := 0
	if params.Offset != nil && *params.Offset >= 0 {
		offset = *params.Offset
	}

	files, total, err := s.db.GetUnmatchedMediaFiles(c.Request.Context(), limit, offset)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to retrieve unmatched media files",
			Details: ptr(err.Error()),
		})
		return
	}

	items := make([]MediaFileItem, 0, len(files))
	for _, f := range files {
		items = append(items, toMediaFileItem(f))
	}

	c.JSON(http.StatusOK, UnmatchedMediaResponse{
		Items: items,
		Total: total,
	})
}

func (s *Server) MatchMediaFile(c *gin.Context, id int) {
	var req MatchMediaRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{
			Error:   "Invalid match request",
			Details: ptr(err.Error()),
		})
		return
	}

	ctx := c.Request.Context()

	// 1. Ensure the movie metadata is synced
	if err := s.SyncMovie(ctx, req.MovieId); err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{
			Error:   fmt.Sprintf("Failed to sync movie %d: %v", req.MovieId, err),
		})
		return
	}

	// 2. Update media file link in DB and clear stale credits cache for the new title
	if err := s.db.UpdateMediaFileMatch(ctx, id, &req.MovieId, "matched"); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to update media file match in database",
			Details: ptr(err.Error()),
		})
		return
	}
	_ = s.db.ClearMediaFileCredits(ctx, id)

	mf, err := s.db.GetMediaFileByID(ctx, id)
	if err != nil || mf == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error: "Failed to reload updated media file",
		})
		return
	}

	c.JSON(http.StatusOK, toMediaFileItem(*mf))
}

func (s *Server) UnmatchMediaFile(c *gin.Context, id int) {
	ctx := c.Request.Context()
	existing, err := s.db.GetMediaFileByID(ctx, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to load media file",
			Details: ptr(err.Error()),
		})
		return
	}
	if existing == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{
			Error: "Media file not found",
		})
		return
	}

	if err := s.db.UpdateMediaFileMatch(ctx, id, nil, "unmatched"); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to unlink media file in database",
			Details: ptr(err.Error()),
		})
		return
	}
	_ = s.db.ClearMediaFileCredits(ctx, id)

	mf, err := s.db.GetMediaFileByID(ctx, id)
	if err != nil || mf == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error: "Failed to reload updated media file",
		})
		return
	}

	c.JSON(http.StatusOK, toMediaFileItem(*mf))
}

func (s *Server) SearchTmdbMovies(c *gin.Context, params SearchTmdbMoviesParams) {
	if s.tmdbClient == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error: "TMDB client is not configured",
		})
		return
	}

	year := 0
	if params.Year != nil {
		year = *params.Year
	}

	results, err := s.tmdbClient.SearchMovies(c.Request.Context(), params.Query, year)
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{
			Error:   "Failed to search TMDB",
			Details: ptr(err.Error()),
		})
		return
	}

	out := make([]TmdbSearchResult, 0, len(results))
	for _, r := range results {
		var posterURL *string
		if r.PosterPath != nil && *r.PosterPath != "" {
			p := "https://image.tmdb.org/t/p/w185" + *r.PosterPath
			posterURL = &p
		}
		out = append(out, TmdbSearchResult{
			Id:            r.ID,
			Title:         r.Title,
			OriginalTitle: ptr(r.OriginalTitle),
			Overview:      ptr(r.Overview),
			ReleaseDate:   r.ReleaseDate,
			PosterUrl:     posterURL,
			VoteAverage:   ptr(float32(r.VoteAverage)),
		})
	}

	c.JSON(http.StatusOK, out)
}

// ----------------------------------------------------------------------------
// Movie Handlers
// ----------------------------------------------------------------------------

func (s *Server) GetGenres(c *gin.Context) {
	genres, err := s.db.ListGenres(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to list genres from database",
			Details: ptr(err.Error()),
		})
		return
	}
	if genres == nil {
		genres = []string{}
	}
	c.JSON(http.StatusOK, genres)
}

func normalizeCommaValues(input *[]string) []string {
	if input == nil {
		return nil
	}
	var out []string
	for _, item := range *input {
		for _, part := range strings.Split(item, ",") {
			part = strings.TrimSpace(part)
			if part != "" {
				out = append(out, part)
			}
		}
	}
	return out
}

func (s *Server) GetMoviesCount(c *gin.Context, params GetMoviesCountParams) {
	query := ""
	if params.Query != nil {
		query = *params.Query
	}
	total, err := s.db.CountMoviesFiltered(c.Request.Context(), db.MovieFilterParams{
		Query:    query,
		Genres:   normalizeCommaValues(params.Genre),
		PersonID: params.PersonId,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to count movies",
			Details: ptr(err.Error()),
		})
		return
	}
	c.JSON(http.StatusOK, MoviesCountResponse{Total: total})
}

func (s *Server) GetMovieFilters(c *gin.Context) {
	opts, err := s.db.GetMovieFilterOptions(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to fetch library filter options",
			Details: ptr(err.Error()),
		})
		return
	}
	c.JSON(http.StatusOK, MovieFiltersResponse{
		Genres:            opts.Genres,
		Containers:        opts.Containers,
		Resolutions:       opts.Resolutions,
		HdrFormats:        opts.HDRFormats,
		VideoCodecs:       opts.VideoCodecs,
		AudioFormats:      opts.AudioFormats,
		AudioChannels:     opts.AudioChannels,
		AudioLanguages:    opts.AudioLanguages,
		SubtitleLanguages: opts.SubtitleLanguages,
		Decades:           opts.Decades,
	})
}

func (s *Server) GetMovies(c *gin.Context, params GetMoviesParams) {
	query := ""
	if params.Query != nil {
		query = *params.Query
	}
	sort := ""
	if params.Sort != nil {
		sort = string(*params.Sort)
	}
	limit := 50
	if params.Limit != nil {
		limit = *params.Limit
	}
	offset := 0
	if params.Offset != nil {
		offset = *params.Offset
	}
	watchStatus := ""
	if params.WatchStatus != nil {
		watchStatus = string(*params.WatchStatus)
	}
	var minRating *float64
	if params.MinRating != nil {
		v := float64(*params.MinRating)
		minRating = &v
	}
	profileID := 0
	if profile := GetCurrentProfile(c); profile != nil {
		profileID = profile.ID
	}

	filterParams := db.MovieFilterParams{
		Query:             query,
		Genres:            normalizeCommaValues(params.Genre),
		PersonID:          params.PersonId,
		HasChapters:       params.HasChapters,
		HasCredits:        params.HasCredits,
		HasSubs:           params.HasSubs,
		MultiAudio:        params.MultiAudio,
		MultipleFiles:     params.MultipleFiles,
		DolbyVision:       params.DolbyVision,
		Containers:        normalizeCommaValues(params.Container),
		Resolutions:       normalizeCommaValues(params.Resolution),
		HDR:               normalizeCommaValues(params.Hdr),
		VideoCodecs:       normalizeCommaValues(params.VideoCodec),
		AudioFormats:      normalizeCommaValues(params.AudioFormat),
		AudioChannels:     normalizeCommaValues(params.AudioChannels),
		AudioLanguages:    normalizeCommaValues(params.AudioLang),
		SubtitleLanguages: normalizeCommaValues(params.SubLang),
		WatchStatus:       watchStatus,
		ProfileID:         profileID,
		Decades:           normalizeCommaValues(params.Decade),
		MinRating:         minRating,
		Sort:              sort,
		Limit:             limit,
		Offset:            offset,
	}

	rows, err := s.db.ListMoviesFiltered(c.Request.Context(), filterParams)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to list movies from database",
			Details: ptr(err.Error()),
		})
		return
	}

	if total, countErr := s.db.CountMoviesFiltered(c.Request.Context(), filterParams); countErr == nil {
		c.Header("X-Total-Count", strconv.Itoa(total))
		c.Header("Access-Control-Expose-Headers", "X-Total-Count")
	}

	summaries := make([]MovieSummary, 0, len(rows))
	for _, r := range rows {
		summaries = append(summaries, s.buildMovieSummary(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
	}

	c.JSON(http.StatusOK, summaries)
}

func (s *Server) buildMovieSummary(id int, title, overview, releaseDate string, voteAverage float64, imagesJSON string) MovieSummary {
	var img MovieImages
	if imagesJSON != "" {
		_ = json.Unmarshal([]byte(imagesJSON), &img)
	}
	if img.PosterThumbUrl == nil && img.PosterUrl != nil {
		if thumb, _ := s.mediaStore.EnsurePosterThumbnail(id); thumb != "" {
			img.PosterThumbUrl = &thumb
		} else {
			img.PosterThumbUrl = img.PosterUrl
		}
	}
	return MovieSummary{
		Id:          id,
		Title:       title,
		Overview:    overview,
		ReleaseDate: releaseDate,
		VoteAverage: ptr(float32(voteAverage)),
		Images:      img,
	}
}

func (s *Server) buildFeaturedMovies(ctx context.Context, limit int) ([]MovieDetails, error) {
	rawList, err := s.db.ListFeaturedMoviesRaw(ctx, limit)
	if err != nil {
		return nil, err
	}

	featured := make([]MovieDetails, 0, len(rawList))
	for _, rawBytes := range rawList {
		var movie MovieDetails
		if err := json.Unmarshal(rawBytes, &movie); err != nil {
			continue
		}
		if len(movie.Cast) > 5 {
			movie.Cast = movie.Cast[:5]
		}
		var directors []CrewMember
		for _, member := range movie.Crew {
			if strings.EqualFold(member.Job, "Director") {
				directors = append(directors, member)
			}
		}
		movie.Crew = directors
		featured = append(featured, movie)
	}
	return featured, nil
}

func (s *Server) GetFeaturedMovies(c *gin.Context, params GetFeaturedMoviesParams) {
	limit := 15
	if params.Limit != nil && *params.Limit > 0 {
		limit = *params.Limit
	}

	featured, err := s.buildFeaturedMovies(c.Request.Context(), limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to fetch featured movies",
			Details: ptr(err.Error()),
		})
		return
	}

	c.JSON(http.StatusOK, featured)
}

func (s *Server) GetRecommendedMovies(c *gin.Context, params GetRecommendedMoviesParams) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusOK, RecommendedMoviesResponse{
			Recommended: []MovieSummary{},
			WatchAgain:  []MovieSummary{},
		})
		return
	}

	limit := 15
	if params.Limit != nil && *params.Limit > 0 {
		limit = *params.Limit
		if limit > 50 {
			limit = 50
		}
	}

	res, err := recommendations.RecommendForProfile(c.Request.Context(), s.db, profile.ID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to compute movie recommendations",
			Details: ptr(err.Error()),
		})
		return
	}

	recommended := make([]MovieSummary, 0, len(res.Recommended))
	for _, r := range res.Recommended {
		recommended = append(recommended, s.buildMovieSummary(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
	}
	watchAgain := make([]MovieSummary, 0, len(res.WatchAgain))
	for _, r := range res.WatchAgain {
		watchAgain = append(watchAgain, s.buildMovieSummary(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
	}

	c.JSON(http.StatusOK, RecommendedMoviesResponse{
		Recommended: recommended,
		WatchAgain:  watchAgain,
	})
}

func (s *Server) GetSimilarMovies(c *gin.Context, id int, params GetSimilarMoviesParams) {
	profile := GetCurrentProfile(c)
	profileID := 0
	if profile != nil {
		profileID = profile.ID
	}

	limit := 12
	if params.Limit != nil && *params.Limit > 0 {
		limit = *params.Limit
		if limit > 30 {
			limit = 30
		}
	}

	rows, err := recommendations.RecommendSimilarMovies(c.Request.Context(), s.db, profileID, id, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to compute similar movies",
			Details: ptr(err.Error()),
		})
		return
	}

	movies := make([]MovieSummary, 0, len(rows))
	for _, r := range rows {
		movies = append(movies, s.buildMovieSummary(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
	}

	c.JSON(http.StatusOK, SimilarMoviesResponse{
		Movies: movies,
	})
}

func (s *Server) SetMovieReaction(c *gin.Context, id int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile selection required"})
		return
	}

	var req SetMovieReactionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Invalid reaction payload", Details: ptr(err.Error())})
		return
	}

	reactionStr := string(req.Reaction)
	if !db.IsValidMovieReaction(reactionStr) {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "Reaction must be dislike, like, or love"})
		return
	}

	if err := s.db.SetProfileMovieReaction(c.Request.Context(), profile.ID, id, reactionStr); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to save movie reaction", Details: ptr(err.Error())})
		return
	}

	reactionVal := MovieReaction(reactionStr)
	c.JSON(http.StatusOK, MovieReactionResponse{
		MovieId:  id,
		Reaction: &reactionVal,
	})
}

func (s *Server) DeleteMovieReaction(c *gin.Context, id int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile selection required"})
		return
	}

	if err := s.db.DeleteProfileMovieReaction(c.Request.Context(), profile.ID, id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to clear movie reaction", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, MovieReactionResponse{
		MovieId:  id,
		Reaction: nil,
	})
}

func (s *Server) GetWatchlist(c *gin.Context, params GetWatchlistParams) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile selection required"})
		return
	}

	limit := 25
	if params.Limit != nil && *params.Limit > 0 {
		limit = *params.Limit
		if limit > 100 {
			limit = 100
		}
	}
	offset := 0
	if params.Offset != nil && *params.Offset > 0 {
		offset = *params.Offset
	}

	rows, err := s.db.ListWatchlistMovies(c.Request.Context(), profile.ID, limit, offset)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load watchlist", Details: ptr(err.Error())})
		return
	}

	movies := make([]MovieSummary, 0, len(rows))
	for _, r := range rows {
		movies = append(movies, s.buildMovieSummary(r.ID, r.Title, r.Overview, r.ReleaseDate, r.VoteAverage, r.ImagesJSON))
	}

	c.JSON(http.StatusOK, WatchlistResponse{
		Movies: movies,
	})
}

func (s *Server) AddMovieToWatchlist(c *gin.Context, id int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile selection required"})
		return
	}

	if err := s.db.AddToWatchlist(c.Request.Context(), profile.ID, db.WatchlistItemTypeTitle, id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to add to watchlist", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, WatchlistStatusResponse{
		MovieId:     id,
		InWatchlist: true,
	})
}

func (s *Server) RemoveMovieFromWatchlist(c *gin.Context, id int) {
	profile := GetCurrentProfile(c)
	if profile == nil {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "Profile selection required"})
		return
	}

	if err := s.db.RemoveFromWatchlist(c.Request.Context(), profile.ID, db.WatchlistItemTypeTitle, id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to remove from watchlist", Details: ptr(err.Error())})
		return
	}

	c.JSON(http.StatusOK, WatchlistStatusResponse{
		MovieId:     id,
		InWatchlist: false,
	})
}

func (s *Server) GetMovieById(c *gin.Context, id int) {
	rawBytes, err := s.db.GetMovieRaw(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Database error retrieving movie",
			Details: ptr(err.Error()),
		})
		return
	}

	if rawBytes == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{
			Error:   fmt.Sprintf("Movie %d not found in local cache", id),
			Details: ptr("Run POST /api/movies/:id/sync to cache this movie and download media assets"),
		})
		return
	}

	var movie MovieDetails
	if err := json.Unmarshal(rawBytes, &movie); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to deserialize movie data",
			Details: ptr(err.Error()),
		})
		return
	}

	if movie.Images.PosterThumbUrl == nil && movie.Images.PosterUrl != nil {
		if thumb, _ := s.mediaStore.EnsurePosterThumbnail(id); thumb != "" {
			movie.Images.PosterThumbUrl = &thumb
		} else {
			movie.Images.PosterThumbUrl = movie.Images.PosterUrl
		}
	}

	// Attach mapped physical media files and derived display tags
	mfs, err := s.db.GetMediaFilesForMovie(c.Request.Context(), id)
	if err == nil {
		if len(mfs) > 0 {
			items := make([]MediaFileItem, 0, len(mfs))
			for _, f := range mfs {
				items = append(items, toMediaFileItem(f))
			}
			s.attachMediaFileLabels(c.Request.Context(), items)
			movie.MediaFiles = &items
			movie.StreamUrl = ptr(fmt.Sprintf("/api/movies/%d/stream", id))
		}
		tags := mediainfo.DeriveDisplayTags(mfs)
		movie.Tags = &tags
	}

	if cols, err := s.db.GetCollectionsForMovie(c.Request.Context(), id); err == nil && len(cols) > 0 {
		colSummaries := make([]CollectionSummary, 0, len(cols))
		for _, col := range cols {
			colSummaries = append(colSummaries, toCollectionSummary(col))
		}
		movie.Collections = &colSummaries
	}

	if profile := GetCurrentProfile(c); profile != nil {
		if wp, err := s.db.GetWatchProgress(c.Request.Context(), profile.ID, id); err == nil && wp != nil {
			movie.WatchProgress = &WatchProgressItem{
				MovieId:         wp.MovieID,
				MediaFileId:     wp.MediaFileID,
				AudioTrackId:    wp.AudioTrackID,
				SubtitleTrackId: wp.SubtitleTrackID,
				PositionSeconds: wp.PositionSeconds,
				DurationSeconds: wp.DurationSeconds,
				Completed:       wp.Completed,
				UpdatedAt:       wp.UpdatedAt.UTC().Format(time.RFC3339),
			}
		}
		if reaction, err := s.db.GetProfileMovieReaction(c.Request.Context(), profile.ID, id); err == nil && reaction != "" {
			r := MovieReaction(reaction)
			movie.UserReaction = &r
		}
		if inWL, err := s.db.IsInWatchlist(c.Request.Context(), profile.ID, db.WatchlistItemTypeTitle, id); err == nil {
			movie.InWatchlist = ptr(inWL)
		}
	}

	s.enrichCreditProfileURLs(c.Request.Context(), &movie)

	c.JSON(http.StatusOK, movie)
}

func (s *Server) enrichCreditProfileURLs(ctx context.Context, movie *MovieDetails) {
	if movie == nil {
		return
	}
	var missingIDs []int
	seen := make(map[int]bool)
	for _, c := range movie.Cast {
		if (c.ProfileUrl == nil || *c.ProfileUrl == "") && !seen[c.Id] {
			seen[c.Id] = true
			missingIDs = append(missingIDs, c.Id)
		}
	}
	for _, cr := range movie.Crew {
		if (cr.ProfileUrl == nil || *cr.ProfileUrl == "") && !seen[cr.Id] {
			seen[cr.Id] = true
			missingIDs = append(missingIDs, cr.Id)
		}
	}
	if len(missingIDs) == 0 {
		return
	}

	cachedURLs, err := s.db.GetPersonProfileURLs(ctx, missingIDs)
	if err != nil {
		cachedURLs = nil
	}

	for i := range movie.Cast {
		c := &movie.Cast[i]
		if c.ProfileUrl != nil && *c.ProfileUrl != "" {
			continue
		}
		if u, ok := cachedURLs[c.Id]; ok && u != "" {
			c.ProfileUrl = ptr(u)
		} else if c.ProfilePath != nil && *c.ProfilePath != "" {
			c.ProfileUrl = ptr("https://image.tmdb.org/t/p/w300" + *c.ProfilePath)
		}
	}

	for i := range movie.Crew {
		cr := &movie.Crew[i]
		if cr.ProfileUrl != nil && *cr.ProfileUrl != "" {
			continue
		}
		if u, ok := cachedURLs[cr.Id]; ok && u != "" {
			cr.ProfileUrl = ptr(u)
		} else if cr.ProfilePath != nil && *cr.ProfilePath != "" {
			cr.ProfileUrl = ptr("https://image.tmdb.org/t/p/w300" + *cr.ProfilePath)
		}
	}
}

func toCollectionSummary(c db.Collection) CollectionSummary {
	return CollectionSummary{
		Id:          c.ID,
		Name:        c.Name,
		Overview:    ptrOrNil(c.Overview),
		PosterUrl:   ptrOrNil(c.PosterURL),
		BackdropUrl: ptrOrNil(c.BackdropURL),
		MovieCount:  c.MovieCount,
	}
}

func (s *Server) ListCollections(c *gin.Context) {
	includeSingle := s.db.GetShowSingleItemCollections(c.Request.Context())
	cols, err := s.db.ListCollections(c.Request.Context(), includeSingle)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to list collections"})
		return
	}
	res := make([]CollectionSummary, 0, len(cols))
	for _, col := range cols {
		res = append(res, toCollectionSummary(col))
	}
	c.JSON(http.StatusOK, res)
}

func (s *Server) GetPersonById(c *gin.Context, id int) {
	ctx := c.Request.Context()

	cached, err := s.db.GetPersonByID(ctx, id)
	if err == nil && cached != nil && time.Since(cached.UpdatedAt) < 30*24*time.Hour {
		c.JSON(http.StatusOK, personRecordToDetail(cached))
		return
	}

	if s.tmdbClient != nil {
		raw, fetchErr := s.tmdbClient.FetchPerson(ctx, id)
		if fetchErr == nil && raw != nil {
			var profileURL *string
			if raw.ProfilePath != nil && *raw.ProfilePath != "" {
				fullURL := "https://image.tmdb.org/t/p/w500" + *raw.ProfilePath
				if savedURL, saveErr := s.mediaStore.SaveImage(ctx, fullURL, fmt.Sprintf("people/%d.jpg", id)); saveErr == nil && savedURL != "" {
					profileURL = &savedURL
				}
			}

			var bioPtr, deptPtr *string
			if strings.TrimSpace(raw.Biography) != "" {
				b := raw.Biography
				bioPtr = &b
			}
			if strings.TrimSpace(raw.KnownForDepartment) != "" {
				d := raw.KnownForDepartment
				deptPtr = &d
			}

			rec := &db.PersonRecord{
				ID:                 raw.ID,
				Name:               raw.Name,
				Biography:          bioPtr,
				Birthday:           raw.Birthday,
				Deathday:           raw.Deathday,
				PlaceOfBirth:       raw.PlaceOfBirth,
				KnownForDepartment: deptPtr,
				ProfilePath:        raw.ProfilePath,
				ProfileURL:         profileURL,
				Popularity:         raw.Popularity,
			}
			_ = s.db.UpsertPerson(ctx, rec)
			c.JSON(http.StatusOK, personRecordToDetail(rec))
			return
		}
	}

	if cached != nil {
		c.JSON(http.StatusOK, personRecordToDetail(cached))
		return
	}

	basic, err := s.db.GetBasicPersonFromMovies(ctx, id)
	if err == nil && basic != nil {
		c.JSON(http.StatusOK, personRecordToDetail(basic))
		return
	}

	c.JSON(http.StatusNotFound, ErrorResponse{Error: "Person not found"})
}

func personRecordToDetail(p *db.PersonRecord) PersonDetail {
	pop := float32(p.Popularity)
	return PersonDetail{
		Id:                 p.ID,
		Name:               p.Name,
		Biography:          p.Biography,
		Birthday:           p.Birthday,
		Deathday:           p.Deathday,
		PlaceOfBirth:       p.PlaceOfBirth,
		KnownForDepartment: p.KnownForDepartment,
		ProfileUrl:         p.ProfileURL,
		Popularity:         &pop,
	}
}

func (s *Server) GetCollectionById(c *gin.Context, id int) {
	col, movieIDs, err := s.db.GetCollectionByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "Failed to load collection"})
		return
	}
	if col == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Collection not found"})
		return
	}

	movies := make([]MovieSummary, 0, len(movieIDs))
	for _, mid := range movieIDs {
		rawBytes, err := s.db.GetMovieRaw(c.Request.Context(), mid)
		if err != nil || rawBytes == nil {
			continue
		}
		var m MovieSummary
		if err := json.Unmarshal(rawBytes, &m); err == nil {
			movies = append(movies, m)
		}
	}

	c.JSON(http.StatusOK, CollectionDetail{
		Id:          col.ID,
		Name:        col.Name,
		Overview:    ptrOrNil(col.Overview),
		PosterUrl:   ptrOrNil(col.PosterURL),
		BackdropUrl: ptrOrNil(col.BackdropURL),
		MovieCount:  col.MovieCount,
		Movies:      movies,
	})
}

func (s *Server) SyncMovieById(c *gin.Context, id int) {
	if err := s.SyncMovie(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{
			Error:   fmt.Sprintf("Failed to sync movie %d from TMDB", id),
			Details: ptr(err.Error()),
		})
		return
	}

	rawBytes, err := s.db.GetMovieRaw(c.Request.Context(), id)
	if err != nil || rawBytes == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error: "Failed to load synced movie record",
		})
		return
	}

	var movie MovieDetails
	_ = json.Unmarshal(rawBytes, &movie)

	mfs, _ := s.db.GetMediaFilesForMovie(c.Request.Context(), id)
	if len(mfs) > 0 {
		items := make([]MediaFileItem, 0, len(mfs))
		for _, f := range mfs {
			items = append(items, toMediaFileItem(f))
		}
		s.attachMediaFileLabels(c.Request.Context(), items)
		movie.MediaFiles = &items
		movie.StreamUrl = ptr(fmt.Sprintf("/api/movies/%d/stream", id))
	}
	tags := mediainfo.DeriveDisplayTags(mfs)
	movie.Tags = &tags

	if cols, err := s.db.GetCollectionsForMovie(c.Request.Context(), id); err == nil && len(cols) > 0 {
		colSummaries := make([]CollectionSummary, 0, len(cols))
		for _, col := range cols {
			colSummaries = append(colSummaries, toCollectionSummary(col))
		}
		movie.Collections = &colSummaries
	}

	if profile := GetCurrentProfile(c); profile != nil {
		if wp, err := s.db.GetWatchProgress(c.Request.Context(), profile.ID, id); err == nil && wp != nil {
			movie.WatchProgress = &WatchProgressItem{
				MovieId:         wp.MovieID,
				MediaFileId:     wp.MediaFileID,
				AudioTrackId:    wp.AudioTrackID,
				SubtitleTrackId: wp.SubtitleTrackID,
				PositionSeconds: wp.PositionSeconds,
				DurationSeconds: wp.DurationSeconds,
				Completed:       wp.Completed,
				UpdatedAt:       wp.UpdatedAt.UTC().Format(time.RFC3339),
			}
		}
		if reaction, err := s.db.GetProfileMovieReaction(c.Request.Context(), profile.ID, id); err == nil && reaction != "" {
			r := MovieReaction(reaction)
			movie.UserReaction = &r
		}
		if inWL, err := s.db.IsInWatchlist(c.Request.Context(), profile.ID, db.WatchlistItemTypeTitle, id); err == nil {
			movie.InWatchlist = ptr(inWL)
		}
	}

	s.enrichCreditProfileURLs(c.Request.Context(), &movie)

	c.JSON(http.StatusOK, movie)
}

func isKeyCrewJob(job string) bool {
	switch strings.ToLower(strings.TrimSpace(job)) {
	case "director",
		"original music composer", "music director", "music", "composer",
		"writer", "screenplay", "story", "screenwriter":
		return true
	default:
		return false
	}
}

// SyncMovie fetches TMDB metadata, downloads poster, backdrop, logo, and person images, and saves to SQLite
func (s *Server) SyncMovie(ctx context.Context, id int) error {
	if s.tmdbClient == nil {
		return fmt.Errorf("TMDB client is not configured")
	}

	fetched, err := s.tmdbClient.FetchMovieComplete(ctx, id)
	if err != nil {
		return fmt.Errorf("TMDB fetch error: %w", err)
	}

	var (
		posterURL   string
		backdropURL string
		logoURL     string
		wg          sync.WaitGroup
	)

	// Download poster
	if fetched.Detail.PosterPath != "" {
		wg.Add(1)
		go func() {
			defer wg.Done()
			fullPoster := "https://image.tmdb.org/t/p/w780" + fetched.Detail.PosterPath
			pURL, err := s.mediaStore.SaveMovieImage(ctx, fullPoster, id, "poster.jpg")
			if err == nil {
				posterURL = pURL
			}
		}()
	}

	// Download backdrop
	if fetched.Detail.BackdropPath != "" {
		wg.Add(1)
		go func() {
			defer wg.Done()
			fullBackdrop := "https://image.tmdb.org/t/p/w1920" + fetched.Detail.BackdropPath
			bURL, err := s.mediaStore.SaveMovieImage(ctx, fullBackdrop, id, "backdrop.jpg")
			if err == nil {
				backdropURL = bURL
			}
		}()
	}

	// Download logo
	if fetched.LogoPath != "" {
		wg.Add(1)
		go func() {
			defer wg.Done()
			fullLogo := "https://image.tmdb.org/t/p/w500" + fetched.LogoPath
			logoExt := strings.ToLower(filepath.Ext(fetched.LogoPath))
			if logoExt == "" {
				logoExt = ".png"
			}
			lURL, err := s.mediaStore.SaveMovieImage(ctx, fullLogo, id, "logo"+logoExt)
			if err == nil {
				logoURL = lURL
			}
		}()
	}

	// Concurrently download cast and crew profile images indexed by person ID
	type personTask struct {
		isCast   bool
		index    int
		personID int
		path     string
	}

	var personTasks []personTask
	for i, cItem := range fetched.Credits.Cast {
		if cItem.ProfilePath != nil && *cItem.ProfilePath != "" {
			personTasks = append(personTasks, personTask{
				isCast:   true,
				index:    i,
				personID: cItem.ID,
				path:     *cItem.ProfilePath,
			})
		}
	}

	for i, crItem := range fetched.Credits.Crew {
		if crItem.ProfilePath != nil && *crItem.ProfilePath != "" && (i < 15 || isKeyCrewJob(crItem.Job)) {
			personTasks = append(personTasks, personTask{
				isCast:   false,
				index:    i,
				personID: crItem.ID,
				path:     *crItem.ProfilePath,
			})
		}
	}

	castProfileURLs := make(map[int]string)
	crewProfileURLs := make(map[int]string)
	var personMu sync.Mutex

	if len(personTasks) > 0 {
		var personWg sync.WaitGroup
		sem := make(chan struct{}, 8)

		for _, task := range personTasks {
			personWg.Add(1)
			go func(t personTask) {
				defer personWg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()

				fullURL := "https://image.tmdb.org/t/p/w300" + t.path
				var subPath string
				if t.isCast {
					subPath = fmt.Sprintf("cast/%d.jpg", t.personID)
				} else {
					subPath = fmt.Sprintf("crew/%d.jpg", t.personID)
				}
				url, err := s.mediaStore.SaveImage(ctx, fullURL, subPath)
				if err == nil && url != "" {
					personMu.Lock()
					if t.isCast {
						castProfileURLs[t.index] = url
					} else {
						crewProfileURLs[t.index] = url
					}
					personMu.Unlock()
				}
			}(task)
		}
		personWg.Wait()
	}

	wg.Wait()

	releaseDate, cert := tmdb.ExtractCertification(&fetched.Detail, "IN")

	cast := make([]CastMember, 0, len(fetched.Credits.Cast))
	for i, cItem := range fetched.Credits.Cast {
		var profileURL *string
		if u, ok := castProfileURLs[i]; ok {
			profileURL = ptr(u)
		} else if cItem.ProfilePath != nil && *cItem.ProfilePath != "" {
			profileURL = ptr("https://image.tmdb.org/t/p/w300" + *cItem.ProfilePath)
		}
		cast = append(cast, CastMember{
			Id:           cItem.ID,
			Name:         cItem.Name,
			OriginalName: ptr(cItem.OriginalName),
			Character:    cItem.Character,
			Order:        ptr(cItem.Order),
			ProfilePath:  cItem.ProfilePath,
			ProfileUrl:   profileURL,
			Popularity:   ptr(float32(cItem.Popularity)),
		})
	}

	crew := make([]CrewMember, 0, len(fetched.Credits.Crew))
	for i, crItem := range fetched.Credits.Crew {
		var profileURL *string
		if u, ok := crewProfileURLs[i]; ok {
			profileURL = ptr(u)
		} else if crItem.ProfilePath != nil && *crItem.ProfilePath != "" {
			profileURL = ptr("https://image.tmdb.org/t/p/w300" + *crItem.ProfilePath)
		}
		crew = append(crew, CrewMember{
			Id:           crItem.ID,
			Name:         crItem.Name,
			OriginalName: ptr(crItem.OriginalName),
			Department:   ptr(crItem.Department),
			Job:          crItem.Job,
			ProfilePath:  crItem.ProfilePath,
			ProfileUrl:   profileURL,
			Popularity:   ptr(float32(crItem.Popularity)),
		})
	}

	genres := make([]Genre, 0, len(fetched.Detail.Genres))
	for _, g := range fetched.Detail.Genres {
		genres = append(genres, Genre{
			Id:   g.ID,
			Name: g.Name,
		})
	}

	var keywords []string
	if fetched.Detail.Keywords != nil {
		for _, kw := range fetched.Detail.Keywords.Keywords {
			name := strings.TrimSpace(kw.Name)
			if name != "" {
				keywords = append(keywords, name)
			}
		}
	}

	var posterThumbURL *string
	if posterURL != "" {
		if thumb, _ := s.mediaStore.EnsurePosterThumbnail(id); thumb != "" {
			posterThumbURL = ptr(thumb)
		} else {
			posterThumbURL = ptr(posterURL)
		}
	}

	movieImages := MovieImages{
		PosterUrl:      ptr(posterURL),
		PosterThumbUrl: posterThumbURL,
		BackdropUrl:    ptr(backdropURL),
		LogoUrl:        ptr(logoURL),
	}

	movie := MovieDetails{
		Id:               fetched.Detail.ID,
		Title:            fetched.Detail.Title,
		OriginalTitle:    ptr(fetched.Detail.OriginalTitle),
		OriginalLanguage: ptr(fetched.Detail.OriginalLanguage),
		Overview:         fetched.Detail.Overview,
		ReleaseDate:      releaseDate,
		Certification:    ptr(cert),
		Runtime:          ptr(fetched.Detail.Runtime),
		Tagline:          ptr(fetched.Detail.Tagline),
		Status:           ptr(fetched.Detail.Status),
		VoteAverage:      ptr(float32(fetched.Detail.VoteAverage)),
		VoteCount:        ptr(fetched.Detail.VoteCount),
		Genres:           genres,
		Keywords:         &keywords,
		Images:           movieImages,
		Cast:             cast,
		Crew:             crew,
		SyncedAt:         ptr(time.Now().UTC().Format(time.RFC3339)),
	}

	var rawMap map[string]interface{}
	bytes, _ := json.Marshal(movie)
	_ = json.Unmarshal(bytes, &rawMap)
	rawMap["credits"] = map[string]interface{}{
		"cast": cast,
		"crew": crew,
	}

	if err := s.db.SaveMovie(ctx, id, rawMap); err != nil {
		return err
	}

	if col := fetched.Detail.BelongsToCollection; col != nil && col.ID > 0 {
		var colPosterURL, colBackdropURL string
		if col.PosterPath != "" {
			if u, err := s.mediaStore.SaveImage(ctx, "https://image.tmdb.org/t/p/w780"+col.PosterPath, fmt.Sprintf("collections/%d/poster.jpg", col.ID)); err == nil {
				colPosterURL = u
			}
		}
		if col.BackdropPath != "" {
			if u, err := s.mediaStore.SaveImage(ctx, "https://image.tmdb.org/t/p/w1280"+col.BackdropPath, fmt.Sprintf("collections/%d/backdrop.jpg", col.ID)); err == nil {
				colBackdropURL = u
			}
		}
		if colID, err := s.db.UpsertTMDBCollection(ctx, col.ID, col.Name, "", colPosterURL, colBackdropURL); err == nil {
			_ = s.db.AddMovieToCollection(ctx, id, colID, 0)
		}
	}

	return nil
}

// SetupRouter configures Gin router with CORS, static images, OpenAPI validation, and API routes
func SetupRouter(s *Server, mediaDir string) (*gin.Engine, error) {
	r := gin.Default()

	r.Use(cors.New(cors.Config{
		AllowAllOrigins:  true,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization", "Range"},
		ExposeHeaders:    []string{"Content-Length", "Content-Range", "Accept-Ranges"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	r.Use(func(c *gin.Context) {
		if strings.HasPrefix(c.Request.URL.Path, "/images/") {
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
			if strings.HasSuffix(c.Request.URL.Path, "/logo.png") {
				rel := strings.TrimPrefix(c.Request.URL.Path, "/images/")
				diskPath := filepath.Join(mediaDir, filepath.FromSlash(rel))
				if f, err := os.Open(diskPath); err == nil {
					var buf [64]byte
					n, _ := f.Read(buf[:])
					_ = f.Close()
					head := strings.TrimSpace(string(buf[:n]))
					if strings.HasPrefix(head, "<?xml") || strings.HasPrefix(head, "<svg") {
						c.Header("Content-Type", "image/svg+xml")
					}
				}
			}
		}
		c.Next()
	})
	r.Static("/images", mediaDir)

	// HLS streaming and WebVTT subtitle endpoints (mounted before OapiRequestValidator for low-latency chunk delivery)
	hlsFileHandler := func(c *gin.Context) {
		sessionID := c.Param("session")
		fileName := c.Param("file")
		s.streamMgr.ServeSessionFile(c, sessionID, fileName)
	}
	r.GET("/api/hls/:session/:file", hlsFileHandler)
	r.HEAD("/api/hls/:session/:file", hlsFileHandler)
	r.POST("/api/hls/stop", s.handleStopHls)
	r.GET("/api/media/:id/hls/master.m3u8", s.handleMediaHls)
	r.GET("/api/movies/:id/hls/master.m3u8", s.handleMovieHls)
	r.GET("/api/media/:id/subtitles/:track", s.handleSubtitleVtt)

	specData, err := rawSpec()
	if err != nil {
		return nil, fmt.Errorf("failed to load embedded OpenAPI spec: %w", err)
	}
	var specMap map[string]interface{}
	if err := json.Unmarshal(specData, &specMap); err == nil {
		if paths, ok := specMap["paths"].(map[string]interface{}); ok {
			if _, exists := paths["/api/movies/featured"]; !exists {
				paths["/api/movies/featured"] = map[string]interface{}{
					"get": map[string]interface{}{
						"operationId": "getFeaturedMovies",
						"parameters": []interface{}{
							map[string]interface{}{
								"name":     "limit",
								"in":       "query",
								"required": false,
								"schema":   map[string]interface{}{"type": "integer"},
							},
						},
						"responses": map[string]interface{}{
							"200": map[string]interface{}{"description": "OK"},
						},
					},
				}
			}
			if _, exists := paths["/api/movies/count"]; !exists {
				paths["/api/movies/count"] = map[string]interface{}{
					"get": map[string]interface{}{
						"operationId": "getMoviesCount",
						"parameters": []interface{}{
							map[string]interface{}{
								"name":     "query",
								"in":       "query",
								"required": false,
								"schema":   map[string]interface{}{"type": "string"},
							},
							map[string]interface{}{
								"name":     "genre",
								"in":       "query",
								"required": false,
								"schema": map[string]interface{}{
									"type":  "array",
									"items": map[string]interface{}{"type": "string"},
								},
							},
						},
						"responses": map[string]interface{}{
							"200": map[string]interface{}{"description": "OK"},
						},
					},
				}
			}
			if _, exists := paths["/api/movies/filters"]; !exists {
				paths["/api/movies/filters"] = map[string]interface{}{
					"get": map[string]interface{}{
						"operationId": "getMovieFilters",
						"responses": map[string]interface{}{
							"200": map[string]interface{}{"description": "OK"},
						},
					},
				}
			}
			if patched, mErr := json.Marshal(specMap); mErr == nil {
				specData = patched
			}
		}
	}
	swagger, err := openapi3.NewLoader().LoadFromData(specData)
	if err != nil {
		return nil, fmt.Errorf("failed to load embedded OpenAPI spec: %w", err)
	}
	swagger.Servers = nil
	validator := ginmiddleware.OapiRequestValidator(swagger)
	r.Use(func(c *gin.Context) {
		if !strings.HasPrefix(c.Request.URL.Path, "/api") {
			c.Next()
			return
		}
		validator(c)
	})
	r.Use(s.AuthMiddleware())

	RegisterHandlers(r, s)

	staticDir := os.Getenv("STATIC_DIR")
	if staticDir == "" {
		staticDir = "/app/public"
	}
	indexPath := filepath.Join(staticDir, "index.html")
	if info, statErr := os.Stat(indexPath); statErr == nil && !info.IsDir() {
		cleanRoot := filepath.Clean(staticDir)
		r.NoRoute(func(c *gin.Context) {
			reqPath := c.Request.URL.Path
			if (c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead) ||
				strings.HasPrefix(reqPath, "/api") ||
				strings.HasPrefix(reqPath, "/images") {
				c.JSON(http.StatusNotFound, ErrorResponse{Error: "Not found"})
				return
			}
			rel := strings.TrimPrefix(filepath.Clean("/"+reqPath), "/")
			if rel != "" && rel != "." {
				candidate := filepath.Join(cleanRoot, rel)
				if strings.HasPrefix(candidate, cleanRoot+string(os.PathSeparator)) {
					if fi, err := os.Stat(candidate); err == nil && !fi.IsDir() {
						if strings.HasPrefix(reqPath, "/assets/") {
							c.Header("Cache-Control", "public, max-age=31536000, immutable")
						}
						c.File(candidate)
						return
					}
				}
			}
			c.Header("Cache-Control", "no-cache")
			c.File(indexPath)
		})
	}

	return r, nil
}

func toMediaFileItem(mf db.MediaFile) MediaFileItem {
	var createdAtStr, updatedAtStr *string
	cStr := mf.CreatedAt.UTC().Format(time.RFC3339)
	uStr := mf.UpdatedAt.UTC().Format(time.RFC3339)
	createdAtStr = &cStr
	updatedAtStr = &uStr

	videoTracks, audioTracks, subtitleTracks := extractTracksFromMediaFile(mf)
	chapters := extractChaptersFromMediaFile(mf)
	streamURL := fmt.Sprintf("/api/media/%d/stream", mf.ID)
	fileTags := mediainfo.DeriveVideoTags(mf)

	return MediaFileItem{
		Id:              mf.ID,
		LibraryId:       mf.LibraryID,
		FilePath:        mf.FilePath,
		FileName:        mf.FileName,
		FileSize:        int(mf.FileSize),
		Extension:       mf.Extension,
		ParsedTitle:     ptrOrNil(mf.ParsedTitle),
		ParsedYear:      mf.ParsedYear,
		MovieId:         mf.MovieID,
		MatchStatus:     MediaFileItemMatchStatus(mf.MatchStatus),
		VideoCodec:      videoTracks,
		VideoTracks:     &videoTracks,
		AudioCodec:      audioTracks,
		AudioTracks:     &audioTracks,
		SubtitleTracks:  &subtitleTracks,
		Subtitles:       &subtitleTracks,
		Chapters:        &chapters,
		StreamUrl:       &streamURL,
		Resolution:      ptrOrNil(mf.Resolution),
		ResolutionLabel: ptrOrNil(mf.ResolutionLabel),
		HdrFormat:       ptrOrNil(mf.HDRFormat),
		AudioChannels:   ptrOrNil(mf.AudioChannels),
		Tags:            &fileTags,
		DurationSeconds: ptrOrNilInt(mf.DurationSeconds),
		CreatedAt:       createdAtStr,
		UpdatedAt:       updatedAtStr,
	}
}

func extractChaptersFromMediaFile(mf db.MediaFile) []ChapterInfo {
	if mf.ChaptersJSON == "" {
		return nil
	}
	var raw []mediainfo.Chapter
	if err := json.Unmarshal([]byte(mf.ChaptersJSON), &raw); err != nil || len(raw) == 0 {
		return nil
	}
	chapters := make([]ChapterInfo, 0, len(raw))
	for _, ch := range raw {
		var thumbPtr *string
		if ch.ThumbnailURL != "" {
			t := ch.ThumbnailURL
			thumbPtr = &t
		}
		chapters = append(chapters, ChapterInfo{
			Index:        ch.Index,
			Title:        ch.Title,
			StartSeconds: float32(ch.StartSeconds),
			EndSeconds:   float32(ch.EndSeconds),
			ThumbnailUrl: thumbPtr,
		})
	}
	return chapters
}

func extractTracksFromMediaFile(mf db.MediaFile) ([]VideoTrackInfo, []AudioTrackInfo, []SubtitleTrackInfo) {
	videoTracks := make([]VideoTrackInfo, 0)
	audioTracks := make([]AudioTrackInfo, 0)
	subtitleTracks := make([]SubtitleTrackInfo, 0)

	if mf.MediaInfoJSON != "" {
		var raw mediainfo.RawMediaInfoOutput
		if err := json.Unmarshal([]byte(mf.MediaInfoJSON), &raw); err == nil {
			vIndex := 1
			aIndex := 1
			sIndex := 1
			for _, track := range raw.Media.Track {
				trackType, _ := track["@type"].(string)
				switch trackType {
				case "Video":
					id := vIndex
					if idStr, ok := track["ID"].(string); ok {
						if parsed, err := strconv.Atoi(idStr); err == nil {
							id = parsed
						}
					}
					vIndex++

					codec, _ := track["Format"].(string)
					var bitrate *int
					if brStr, ok := track["BitRate"].(string); ok {
						if br, err := strconv.Atoi(brStr); err == nil && br > 0 {
							bitrate = &br
						}
					}
					if bitrate == nil {
						if brStr, ok := track["BitRate_Nominal"].(string); ok {
							if br, err := strconv.Atoi(brStr); err == nil && br > 0 {
								bitrate = &br
							}
						}
					}

					var trackName *string
					if t, ok := track["Title"].(string); ok && t != "" {
						trackName = &t
					}

					var res *string
					w, _ := track["Width"].(string)
					h, _ := track["Height"].(string)
					if w != "" && h != "" {
						r := fmt.Sprintf("%sx%s", w, h)
						res = &r
					}

					var prof *string
					if p, ok := track["Format_Profile"].(string); ok && p != "" {
						prof = &p
					}

					var hdr *string
					if h, ok := track["HDR_Format"].(string); ok && h != "" {
						hdr = &h
					}

					videoTracks = append(videoTracks, VideoTrackInfo{
						Id:         id,
						Codec:      codec,
						Bitrate:    bitrate,
						TrackName:  trackName,
						Title:      trackName,
						Resolution: res,
						Profile:    prof,
						HdrFormat:  hdr,
					})

				case "Audio":
					id := aIndex
					if idStr, ok := track["ID"].(string); ok {
						if parsed, err := strconv.Atoi(idStr); err == nil {
							id = parsed
						}
					}
					aIndex++

					codec := mediainfo.ResolveAudioTrackCodec(track)
					if codec == "" {
						if comm, ok := track["Format_Commercial_IfAny"].(string); ok && comm != "" {
							codec = comm
						} else if fmtStr, ok := track["Format"].(string); ok {
							codec = fmtStr
						}
					}

					var bitrate *int
					if brStr, ok := track["BitRate"].(string); ok {
						if br, err := strconv.Atoi(brStr); err == nil && br > 0 {
							bitrate = &br
						}
					}
					if bitrate == nil {
						if brStr, ok := track["BitRate_Nominal"].(string); ok {
							if br, err := strconv.Atoi(brStr); err == nil && br > 0 {
								bitrate = &br
							}
						}
					}

					var trackName *string
					if t, ok := track["Title"].(string); ok && t != "" {
						trackName = &t
					}

					var channels *string
					if ch, ok := track["Channels"].(string); ok {
						formatted := mediainfo.FormatChannels(ch)
						channels = &formatted
					}

					var lang *string
					if l := mediainfo.ExtractTrackLanguage(track); l != "" {
						lang = &l
					}

					audioTags := mediainfo.DeriveAudioTrackTags(track)
					audioTracks = append(audioTracks, AudioTrackInfo{
						Id:        id,
						Codec:     codec,
						Bitrate:   bitrate,
						TrackName: trackName,
						Title:     trackName,
						Channels:  channels,
						Language:  lang,
						Tags:      &audioTags,
					})

				case "Text", "Subtitle":
					id := sIndex
					if idStr, ok := track["ID"].(string); ok {
						if parsed, err := strconv.Atoi(idStr); err == nil {
							id = parsed
						}
					}
					sIndex++

					format, _ := track["Format"].(string)
					codec := format
					if comm, ok := track["Format_Commercial_IfAny"].(string); ok && comm != "" {
						codec = comm
					}
					if isUnsupportedSubtitleFormat(format, codec) {
						continue
					}

					var trackName *string
					if t, ok := track["Title"].(string); ok && t != "" {
						trackName = &t
					}

					var lang *string
					if l := mediainfo.ExtractTrackLanguage(track); l != "" {
						lang = &l
					}

					var isDefault *bool
					if defStr, ok := track["Default"].(string); ok {
						d := strings.EqualFold(defStr, "yes")
						isDefault = &d
					}

					titleLower := ""
					if trackName != nil {
						titleLower = strings.ToLower(*trackName)
					}

					var isForced *bool
					if fStr, ok := track["Forced"].(string); ok {
						f := strings.Contains(strings.ToLower(fStr), "yes")
						isForced = &f
					}
					if (isForced == nil || !*isForced) && strings.Contains(titleLower, "forced") {
						f := true
						isForced = &f
					}

					var isSDH *bool
					if strings.Contains(titleLower, "sdh") || strings.Contains(titleLower, "cc") {
						sdh := true
						isSDH = &sdh
					}

					subTags := mediainfo.DeriveSubtitleTrackTags(track)
					subtitleTracks = append(subtitleTracks, SubtitleTrackInfo{
						Id:        id,
						Format:    format,
						Codec:     &codec,
						TrackName: trackName,
						Title:     trackName,
						Language:  lang,
						IsDefault: isDefault,
						IsForced:  isForced,
						IsSdh:     isSDH,
						Tags:      &subTags,
					})
				}
			}
		}
	}

	// Fallback if no tracks parsed from JSON
	if len(videoTracks) == 0 && mf.VideoCodec != "" {
		videoTracks = append(videoTracks, VideoTrackInfo{
			Id:         1,
			Codec:      mf.VideoCodec,
			Resolution: ptrOrNil(mf.Resolution),
			HdrFormat:  ptrOrNil(mf.HDRFormat),
		})
	}
	if len(audioTracks) == 0 && mf.AudioCodec != "" {
		codecTag := mediainfo.ResolveCodecString(mf.AudioCodec)
		if codecTag == "" {
			codecTag = mf.AudioCodec
		}
		var fallbackTags []string
		if codecTag != "" {
			fallbackTags = append(fallbackTags, codecTag)
		}
		if mf.AudioChannels == "7.1" || mf.AudioChannels == "5.1" {
			fallbackTags = append(fallbackTags, mf.AudioChannels)
		}
		audioTracks = append(audioTracks, AudioTrackInfo{
			Id:       2,
			Codec:    codecTag,
			Channels: ptrOrNil(mf.AudioChannels),
			Tags:     &fallbackTags,
		})
	}

	return videoTracks, audioTracks, subtitleTracks
}

func ptrOrNil(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func ptrOrNilInt(n int) *int {
	if n <= 0 {
		return nil
	}
	return &n
}

func ptr[T any](v T) *T {
	return &v
}

func init() {
	_ = mime.AddExtensionType(".mkv", "video/x-matroska")
	_ = mime.AddExtensionType(".mp4", "video/mp4")
	_ = mime.AddExtensionType(".m4v", "video/mp4")
	_ = mime.AddExtensionType(".webm", "video/webm")
	_ = mime.AddExtensionType(".mov", "video/quicktime")
	_ = mime.AddExtensionType(".avi", "video/x-msvideo")
}

func getMediaMimeType(filePath string) string {
	ext := strings.ToLower(filepath.Ext(filePath))
	switch ext {
	case ".mkv":
		return "video/x-matroska"
	case ".mp4", ".m4v":
		return "video/mp4"
	case ".webm":
		return "video/webm"
	case ".mov":
		return "video/quicktime"
	case ".avi":
		return "video/x-msvideo"
	case ".ts":
		return "video/mp2t"
	}
	if t := mime.TypeByExtension(ext); t != "" {
		return t
	}
	return "application/octet-stream"
}

func serveVideoFile(c *gin.Context, filePath string) {
	st, err := os.Stat(filePath)
	if err != nil {
		if os.IsNotExist(err) {
			c.JSON(http.StatusNotFound, ErrorResponse{
				Error:   "Media file not found on disk",
				Details: ptr(filePath),
			})
			return
		}
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to access media file",
			Details: ptr(err.Error()),
		})
		return
	}

	if st.IsDir() {
		c.JSON(http.StatusBadRequest, ErrorResponse{
			Error: "Path is a directory, not a video file",
		})
		return
	}

	mimeType := getMediaMimeType(filePath)
	c.Header("Content-Type", mimeType)
	c.Header("Accept-Ranges", "bytes")

	http.ServeFile(c.Writer, c.Request, filePath)
}

func (s *Server) StreamMovie(c *gin.Context, id int, params StreamMovieParams) {
	mfs, err := s.db.GetMediaFilesForMovie(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Database error retrieving media files",
			Details: ptr(err.Error()),
		})
		return
	}
	if len(mfs) == 0 {
		c.JSON(http.StatusNotFound, ErrorResponse{
			Error: fmt.Sprintf("No media files found for movie ID %d", id),
		})
		return
	}

	primaryFile := mfs[0]
	serveVideoFile(c, primaryFile.FilePath)
}

func (s *Server) StreamMediaFile(c *gin.Context, id int, params StreamMediaFileParams) {
	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Database error retrieving media file",
			Details: ptr(err.Error()),
		})
		return
	}
	if mf == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{
			Error: fmt.Sprintf("Media file %d not found", id),
		})
		return
	}

	serveVideoFile(c, mf.FilePath)
}

func (s *Server) handleMediaHls(c *gin.Context) {
	idStr := c.Param("id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid media file ID"})
		return
	}

	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil || mf == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("Media file %d not found", id)})
		return
	}

	audioTrackID := -1
	if aStr := c.Query("audio"); aStr != "" {
		if parsed, err := strconv.Atoi(aStr); err == nil {
			audioTrackID = parsed
		}
	}

	audioStreamIndex := resolveAudioStreamIndex(mf, audioTrackID)

	var startSeconds float64
	if sStr := c.Query("start"); sStr != "" {
		if parsed, err := strconv.ParseFloat(sStr, 64); err == nil && parsed > 0 {
			startSeconds = parsed
		}
	}

	clientKey := getClientKey(c)
	duration := float64(mf.DurationSeconds)
	if duration == 0 && mf.MovieID != nil {
		if raw, err := s.db.GetMovieRaw(c.Request.Context(), *mf.MovieID); err == nil && raw != nil {
			var m MovieDetails
			if json.Unmarshal(raw, &m) == nil && m.Runtime != nil && *m.Runtime > 0 {
				duration = float64(*m.Runtime * 60)
			}
		}
	}
	var movieID int
	if mf.MovieID != nil {
		movieID = *mf.MovieID
	}
	var profileID int
	currentProfile := GetCurrentProfile(c)
	if currentProfile != nil {
		profileID = currentProfile.ID
	}
	var audioTrackIDPtr *int
	if audioTrackID >= 0 {
		audioTrackIDPtr = &audioTrackID
	}
	var subTrackIDPtr *int
	if sStr := c.Query("sub"); sStr != "" {
		if parsed, err := strconv.Atoi(sStr); err == nil && parsed >= 0 {
			subTrackIDPtr = &parsed
		}
	}

	session, err := s.streamMgr.GetOrCreateSession(clientKey, mf.ID, movieID, profileID, audioTrackIDPtr, subTrackIDPtr, mf.FilePath, audioStreamIndex, startSeconds, duration, mf.VideoCodec, stream.ResolveTranscodePlan(mf.VideoCodec, "", 0, mf.FilePath, nil))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": fmt.Sprintf("Failed to start HLS session: %v", err)})
		return
	}

	c.Header("Content-Type", "application/vnd.apple.mpegurl")
	c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
	c.Header("Access-Control-Allow-Origin", "*")

	masterM3u8 := fmt.Sprintf("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n#EXT-X-STREAM-INF:BANDWIDTH=20000000\n/api/hls/%s/stream.m3u8\n", session.ID)
	c.String(http.StatusOK, masterM3u8)
}

// CreatePlaybackSession Create or update playback session for a movie
// (POST /api/movies/{id}/playback/session)
func (s *Server) CreatePlaybackSession(c *gin.Context, id int) {
	var req CreatePlaybackSessionRequest
	if c.Request.Body != nil && c.Request.ContentLength > 0 {
		_ = c.ShouldBindJSON(&req)
	}

	mfs, err := s.db.GetMediaFilesForMovie(c.Request.Context(), id)
	if err != nil || len(mfs) == 0 {
		c.JSON(http.StatusNotFound, ErrorResponse{
			Error: fmt.Sprintf("No media files found for movie ID %d", id),
		})
		return
	}

	var profileID int
	currentProfile := GetCurrentProfile(c)
	if currentProfile != nil {
		profileID = currentProfile.ID
	}

	var savedProgress *db.WatchProgressRow
	if profileID > 0 {
		savedProgress, _ = s.db.GetWatchProgress(c.Request.Context(), profileID, id)
	}

	// 1. Resolve Media File
	var activeMF *db.MediaFile
	if req.MediaFileId != nil && *req.MediaFileId > 0 {
		for i := range mfs {
			if mfs[i].ID == *req.MediaFileId {
				activeMF = &mfs[i]
				break
			}
		}
	}
	if activeMF == nil && savedProgress != nil && savedProgress.MediaFileID != nil {
		for i := range mfs {
			if mfs[i].ID == *savedProgress.MediaFileID {
				activeMF = &mfs[i]
				break
			}
		}
	}
	if activeMF == nil {
		activeMF = &mfs[0]
	}

	// 2. Resolve Duration
	duration := float64(activeMF.DurationSeconds)
	if duration == 0 {
		if raw, err := s.db.GetMovieRaw(c.Request.Context(), id); err == nil && raw != nil {
			var m MovieDetails
			if json.Unmarshal(raw, &m) == nil && m.Runtime != nil && *m.Runtime > 0 {
				duration = float64(*m.Runtime * 60)
			}
		}
	}

	sameMediaFile := savedProgress != nil && savedProgress.MediaFileID != nil && *savedProgress.MediaFileID == activeMF.ID

	// 3. Resolve Audio Track
	audioTrackID := -1
	if req.AudioTrackId != nil {
		audioTrackID = *req.AudioTrackId
	} else if sameMediaFile && savedProgress.AudioTrackID != nil {
		audioTrackID = *savedProgress.AudioTrackID
	}
	audioStreamIndex, audioCodec, audioChannels := resolveAudioTrackMeta(activeMF, audioTrackID)
	var audioTrackIDPtr *int
	if audioTrackID >= 0 {
		audioTrackIDPtr = &audioTrackID
	}

	// 4. Resolve Subtitle Track
	var subTrackIDPtr *int
	if req.SubtitleTrackId != nil {
		if *req.SubtitleTrackId > 0 {
			subTrackIDPtr = req.SubtitleTrackId
		}
	} else if sameMediaFile && savedProgress.SubtitleTrackID != nil && (req.FromStart == nil || !*req.FromStart) {
		subTrackIDPtr = savedProgress.SubtitleTrackID
	} else if currentProfile != nil && currentProfile.SubtitlePrefs != nil {
		subTrackIDPtr = selectPreferredSubtitleTrackID(*activeMF, currentProfile.SubtitlePrefs)
	}

	// 5. Resolve Starting Position
	var startSeconds float64 = 0
	if req.StartSeconds != nil && *req.StartSeconds >= 0 {
		startSeconds = float64(*req.StartSeconds)
	} else if req.FromStart != nil && *req.FromStart {
		startSeconds = 0
	} else if savedProgress != nil && !savedProgress.Completed && savedProgress.PositionSeconds > 0 {
		startSeconds = float64(savedProgress.PositionSeconds)
	}

	caps := toStreamCapabilities(req.Capabilities)
	plan := stream.ResolveTranscodePlan(activeMF.VideoCodec, audioCodec, audioChannels, activeMF.FilePath, caps)

	ext := strings.ToLower(filepath.Ext(activeMF.FilePath))
	if ext != ".mkv" && ext != ".mp4" && ext != ".m4v" && plan.VideoCopy && plan.AudioCopy {
		chapters := extractChaptersFromMediaFile(*activeMF)
		creditsStart, creditsEnd, _, _ := s.resolveOrScheduleCredits(c.Request.Context(), id, activeMF)
		vTrans := false
		aTrans := false
		copyStr := "copy"
		c.JSON(http.StatusOK, PlaybackSessionResponse{
			StreamId:            fmt.Sprintf("direct_%d_%d", id, activeMF.ID),
			StreamUrl:           fmt.Sprintf("/api/media/%d/stream", activeMF.ID),
			MovieId:             id,
			MediaFileId:         activeMF.ID,
			AudioTrackId:        audioTrackIDPtr,
			SubtitleTrackId:     subTrackIDPtr,
			StartSeconds:        float32(startSeconds),
			DurationSeconds:     float32(duration),
			Chapters:            &chapters,
			VideoTranscoding:    &vTrans,
			AudioTranscoding:    &aTrans,
			TargetVideoCodec:    &copyStr,
			TargetAudioCodec:    &copyStr,
			CreditsStartSeconds: creditsStart,
			CreditsEndSeconds:   creditsEnd,
		})
		return
	}

	clientKey := getClientKey(c)
	session, err := s.streamMgr.GetOrCreateSession(
		clientKey,
		activeMF.ID,
		id,
		profileID,
		audioTrackIDPtr,
		subTrackIDPtr,
		activeMF.FilePath,
		audioStreamIndex,
		startSeconds,
		duration,
		activeMF.VideoCodec,
		plan,
	)
	if err != nil {
		ua := c.Request.UserAgent()
		ip := c.ClientIP()
		var uid *int
		var uname *string
		if u := GetCurrentUser(c); u != nil {
			uid = &u.ID
			uname = &u.Username
		}
		var pid *int
		var pname *string
		if currentProfile != nil {
			pid = &currentProfile.ID
			pname = &currentProfile.Name
		}
		errMsg := err.Error()
		_ = s.db.RecordActivityLog(c.Request.Context(), db.ActivityLogEntry{
			EventType:   "playback_error",
			UserID:      uid,
			Username:    uname,
			ProfileID:   pid,
			ProfileName: pname,
			MovieID:     &id,
			MovieTitle:  s.resolveMovieTitle(c.Request.Context(), id),
			MediaFileID: &activeMF.ID,
			UserAgent:   ptrOrNil(ua),
			IPAddress:   ptrOrNil(ip),
			Details:     &errMsg,
		})
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error: fmt.Sprintf("Failed to start playback session: %v", err),
		})
		return
	}

	chapters := extractChaptersFromMediaFile(*activeMF)
	vTrans := !plan.VideoCopy
	aTrans := !plan.AudioCopy
	targetV := plan.TargetVideoCodec
	targetA := plan.TargetAudioCodec
	var targetACh *int
	if plan.TargetAudioCh > 0 {
		ch := plan.TargetAudioCh
		targetACh = &ch
	}
	actualStart := float32(session.ActualStartSeconds)
	creditsStart, creditsEnd, _, _ := s.resolveOrScheduleCredits(c.Request.Context(), id, activeMF)
	resp := PlaybackSessionResponse{
		StreamId:            session.ID,
		StreamUrl:           fmt.Sprintf("/api/hls/%s/master.m3u8", session.ID),
		MovieId:             id,
		MediaFileId:         activeMF.ID,
		AudioTrackId:        audioTrackIDPtr,
		SubtitleTrackId:     subTrackIDPtr,
		StartSeconds:        float32(startSeconds),
		ActualStartSeconds:  &actualStart,
		DurationSeconds:     float32(duration),
		Chapters:            &chapters,
		VideoTranscoding:    &vTrans,
		AudioTranscoding:    &aTrans,
		TargetVideoCodec:    &targetV,
		TargetAudioCodec:    &targetA,
		TargetAudioChannels: targetACh,
		CreditsStartSeconds: creditsStart,
		CreditsEndSeconds:   creditsEnd,
	}

	c.JSON(http.StatusOK, resp)
}

func (s *Server) handleMovieHls(c *gin.Context) {
	idStr := c.Param("id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid movie ID"})
		return
	}

	mfs, err := s.db.GetMediaFilesForMovie(c.Request.Context(), id)
	if err != nil || len(mfs) == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("No media files found for movie ID %d", id)})
		return
	}

	primary := mfs[0]
	audioTrackID := -1
	if aStr := c.Query("audio"); aStr != "" {
		if parsed, err := strconv.Atoi(aStr); err == nil {
			audioTrackID = parsed
		}
	}

	audioStreamIndex := resolveAudioStreamIndex(&primary, audioTrackID)

	var startSeconds float64
	if sStr := c.Query("start"); sStr != "" {
		if parsed, err := strconv.ParseFloat(sStr, 64); err == nil && parsed > 0 {
			startSeconds = parsed
		}
	}

	clientKey := getClientKey(c)
	duration := float64(primary.DurationSeconds)
	if duration == 0 {
		if raw, err := s.db.GetMovieRaw(c.Request.Context(), id); err == nil && raw != nil {
			var m MovieDetails
			if json.Unmarshal(raw, &m) == nil && m.Runtime != nil && *m.Runtime > 0 {
				duration = float64(*m.Runtime * 60)
			}
		}
	}
	movieID := id
	var profileID int
	currentProfile := GetCurrentProfile(c)
	if currentProfile != nil {
		profileID = currentProfile.ID
	}
	var audioTrackIDPtr *int
	if audioTrackID >= 0 {
		audioTrackIDPtr = &audioTrackID
	}
	var subTrackIDPtr *int
	if sStr := c.Query("sub"); sStr != "" {
		if parsed, err := strconv.Atoi(sStr); err == nil && parsed >= 0 {
			subTrackIDPtr = &parsed
		}
	}

	session, err := s.streamMgr.GetOrCreateSession(clientKey, primary.ID, movieID, profileID, audioTrackIDPtr, subTrackIDPtr, primary.FilePath, audioStreamIndex, startSeconds, duration, primary.VideoCodec, stream.ResolveTranscodePlan(primary.VideoCodec, "", 0, primary.FilePath, nil))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": fmt.Sprintf("Failed to start HLS session: %v", err)})
		return
	}

	c.Header("Content-Type", "application/vnd.apple.mpegurl")
	c.Header("Cache-Control", "no-cache, no-store, must-revalidate")
	c.Header("Access-Control-Allow-Origin", "*")

	masterM3u8 := fmt.Sprintf("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-START:TIME-OFFSET=0,PRECISE=YES\n#EXT-X-STREAM-INF:BANDWIDTH=20000000\n/api/hls/%s/stream.m3u8\n", session.ID)
	c.String(http.StatusOK, masterM3u8)
}

func (s *Server) handleStopHls(c *gin.Context) {
	sessionID := c.Query("session")
	if sessionID != "" {
		s.streamMgr.StopSession(sessionID)
	} else {
		clientKey := getClientKey(c)
		s.streamMgr.StopClientSession(clientKey)
	}
	c.Status(http.StatusNoContent)
}

func getClientKey(c *gin.Context) string {
	ip := c.ClientIP()
	if ip == "" {
		ip = c.Request.RemoteAddr
		if host, _, err := net.SplitHostPort(ip); err == nil {
			ip = host
		}
	}
	ua := c.Request.UserAgent()
	return fmt.Sprintf("%s|%s", ip, ua)
}

func (s *Server) handleSubtitleVtt(c *gin.Context) {
	idStr := c.Param("id")
	id, err := strconv.Atoi(idStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid media file ID"})
		return
	}

	trackStr := c.Param("track")
	trackStr = strings.TrimSuffix(trackStr, ".vtt")
	trackID, err := strconv.Atoi(trackStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid subtitle track ID"})
		return
	}

	mf, err := s.db.GetMediaFileByID(c.Request.Context(), id)
	if err != nil || mf == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("Media file %d not found", id)})
		return
	}

	subIndex := resolveSubtitleStreamIndex(mf, trackID)
	if subIndex < 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("Subtitle track %d not found", trackID)})
		return
	}

	var startSeconds float64
	if sStr := c.Query("start"); sStr != "" {
		if parsed, err := strconv.ParseFloat(sStr, 64); err == nil && parsed > 0 {
			startSeconds = parsed
		}
	}

	c.Header("Content-Type", "text/vtt; charset=utf-8")
	if startSeconds > 0 {
		c.Header("Cache-Control", "private, max-age=60")
	} else {
		c.Header("Cache-Control", "public, max-age=86400")
	}
	c.Header("Access-Control-Allow-Origin", "*")

	if err := s.streamMgr.ServeOrExtractSubtitleVTT(c.Request.Context(), mf.ID, mf.FilePath, subIndex, startSeconds, c.Writer); err != nil {
		log.Printf("[VTT] Error extracting subtitle track %d: %v", trackID, err)
	}
}

func isUnsupportedSubtitleFormat(format, codec string) bool {
	combined := strings.ToLower(format + " " + codec)
	return strings.Contains(combined, "pgs") ||
		strings.Contains(combined, "vobsub") ||
		strings.Contains(combined, "dvd_subtitle") ||
		strings.Contains(combined, "dvb_subtitle") ||
		strings.Contains(combined, "dvb subtitle")
}

var langAliases = map[string][]string{
	"en": {"en", "eng", "english"},
	"ja": {"ja", "jpn", "japanese"},
	"es": {"es", "spa", "spanish"},
	"fr": {"fr", "fra", "fre", "french"},
	"de": {"de", "deu", "ger", "german"},
	"hi": {"hi", "hin", "hindi"},
	"ko": {"ko", "kor", "korean"},
	"zh": {"zh", "zho", "chi", "chinese"},
	"ta": {"ta", "tam", "tamil"},
	"ml": {"ml", "mal", "malayalam"},
	"te": {"te", "tel", "telugu"},
	"pt": {"pt", "por", "portuguese"},
	"it": {"it", "ita", "italian"},
	"ar": {"ar", "ara", "arabic"},
	"ru": {"ru", "rus", "russian"},
}

func matchesLanguagePref(trackLang, pref string) bool {
	tl := strings.ToLower(strings.TrimSpace(trackLang))
	pl := strings.ToLower(strings.TrimSpace(pref))
	if tl == "" || pl == "" {
		return false
	}
	if tl == pl || strings.HasPrefix(tl, pl+"-") || strings.HasPrefix(tl, pl+" ") {
		return true
	}
	for _, aliases := range langAliases {
		trackMatch := false
		prefMatch := false
		for _, a := range aliases {
			if tl == a || strings.HasPrefix(tl, a+"-") || strings.HasPrefix(tl, a+" ") {
				trackMatch = true
			}
			if pl == a {
				prefMatch = true
			}
		}
		if trackMatch && prefMatch {
			return true
		}
	}
	return false
}

func selectPreferredSubtitleTrackID(mf db.MediaFile, prefs *db.SubtitlePreferences) *int {
	if prefs == nil || len(prefs.PreferredLanguages) == 0 {
		return nil
	}
	_, _, subTracks := extractTracksFromMediaFile(mf)
	if len(subTracks) == 0 {
		return nil
	}

	for _, prefLang := range prefs.PreferredLanguages {
		var best *SubtitleTrackInfo
		bestScore := -1
		for i := range subTracks {
			t := &subTracks[i]
			if t.IsForced != nil && *t.IsForced {
				continue
			}
			if t.Language == nil || !matchesLanguagePref(*t.Language, prefLang) {
				continue
			}
			isSDH := t.IsSdh != nil && *t.IsSdh
			isDefault := t.IsDefault != nil && *t.IsDefault

			score := 0
			if prefs.PreferSDH == isSDH {
				score += 10
			}
			if isDefault {
				score += 1
			}
			if score > bestScore {
				bestScore = score
				best = t
			}
		}
		if best != nil {
			id := best.Id
			return &id
		}
	}
	return nil
}

func toStreamCapabilities(c *ClientPlaybackCapabilities) *stream.Capabilities {
	if c == nil {
		return nil
	}
	caps := &stream.Capabilities{}
	if c.VideoCodecs != nil {
		caps.VideoCodecs = *c.VideoCodecs
	}
	if c.AudioCodecs != nil {
		caps.AudioCodecs = *c.AudioCodecs
	}
	if c.AudioChannelCodecs != nil {
		caps.AudioChannelCodecs = *c.AudioChannelCodecs
	}
	if c.MaxAudioChannels != nil {
		caps.MaxAudioChannels = *c.MaxAudioChannels
	}
	return caps
}

func resolveAudioStreamIndex(mf *db.MediaFile, audioTrackID int) int {
	idx, _, _ := resolveAudioTrackMeta(mf, audioTrackID)
	return idx
}

func resolveAudioTrackMeta(mf *db.MediaFile, audioTrackID int) (int, string, int) {
	if mf == nil || mf.MediaInfoJSON == "" {
		return 0, "", 0
	}
	var raw mediainfo.RawMediaInfoOutput
	if err := json.Unmarshal([]byte(mf.MediaInfoJSON), &raw); err != nil {
		return 0, "", 0
	}

	audioIdx := 0
	firstCodec := ""
	firstChannels := 0
	for _, track := range raw.Media.Track {
		trackType, _ := track["@type"].(string)
		if trackType == "Audio" {
			codec, _ := track["Format"].(string)
			if codec == "" {
				codec, _ = track["CodecID"].(string)
			}
			channels := parseAudioChannels(track)
			if audioIdx == 0 {
				firstCodec = codec
				firstChannels = channels
			}
			if audioTrackID > 0 {
				if idStr, ok := track["ID"].(string); ok {
					if id, err := strconv.Atoi(idStr); err == nil && id == audioTrackID {
						return audioIdx, codec, channels
					}
				}
				if audioIdx+1 == audioTrackID {
					return audioIdx, codec, channels
				}
			}
			audioIdx++
		}
	}
	return 0, firstCodec, firstChannels
}

func parseAudioChannels(track map[string]interface{}) int {
	for _, key := range []string{"Channels", "Channel(s)"} {
		if v, ok := track[key]; ok {
			switch val := v.(type) {
			case float64:
				if val > 0 {
					return int(val)
				}
			case string:
				if n, err := strconv.Atoi(strings.Fields(val)[0]); err == nil && n > 0 {
					return n
				}
			}
		}
	}
	return 0
}

func resolveSubtitleStreamIndex(mf *db.MediaFile, subtitleTrackID int) int {
	if mf == nil || mf.MediaInfoJSON == "" {
		return -1
	}
	var raw mediainfo.RawMediaInfoOutput
	if err := json.Unmarshal([]byte(mf.MediaInfoJSON), &raw); err != nil {
		return -1
	}

	subIdx := 0
	for _, track := range raw.Media.Track {
		trackType, _ := track["@type"].(string)
		if trackType == "Text" || trackType == "Subtitle" {
			if subtitleTrackID > 0 {
				if idStr, ok := track["ID"].(string); ok {
					if id, err := strconv.Atoi(idStr); err == nil && id == subtitleTrackID {
						return subIdx
					}
				}
				if subIdx+1 == subtitleTrackID {
					return subIdx
				}
			}
			subIdx++
		}
	}
	return -1
}
