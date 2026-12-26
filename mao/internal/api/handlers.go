package api

import (
	"context"
	"sync"
	"encoding/json"
	"fmt"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	ginmiddleware "github.com/oapi-codegen/gin-middleware"

	"mao/internal/db"
	"mao/internal/media"
	"mao/internal/recommendations"
	"mao/internal/scanner"
	"mao/internal/stream"
	"mao/internal/tmdb"
)

type cachedRecs struct {
	result    *recommendations.RecommendationResult
	expiresAt time.Time
}

type Server struct {
	db          *db.DB
	mediaStore  *media.Storage
	tmdbClient  *tmdb.Client
	scanner     *scanner.Scanner
	watcher     *scanner.Watcher
	streamMgr   *stream.Manager
	recsCacheMu sync.RWMutex
	recsCache   map[int]cachedRecs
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
			Type:          LibraryType(l.Type),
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

	libType := db.LibraryTypeMovie
	if req.Type != nil && *req.Type != "" {
		libType = string(*req.Type)
	}
	lib, err := s.db.CreateLibraryWithType(c.Request.Context(), req.Name, cleanPath, libType)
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
		Type:    LibraryType(lib.Type),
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

	if req.ShowId != nil && *req.ShowId > 0 {
		if req.SeasonNumber == nil || req.EpisodeNumber == nil {
			c.JSON(http.StatusBadRequest, ErrorResponse{
				Error: "season_number and episode_number are required when matching a TV show",
			})
			return
		}
		if err := s.SyncShowSeason(ctx, *req.ShowId, *req.SeasonNumber); err != nil {
			c.JSON(http.StatusBadGateway, ErrorResponse{
				Error: fmt.Sprintf("Failed to sync show %d S%02d: %v", *req.ShowId, *req.SeasonNumber, err),
			})
			return
		}
		ep, err := s.db.GetEpisodeByNumber(ctx, *req.ShowId, *req.SeasonNumber, *req.EpisodeNumber)
		if err != nil || ep == nil {
			c.JSON(http.StatusNotFound, ErrorResponse{
				Error: fmt.Sprintf("Episode S%02dE%02d not found for show %d", *req.SeasonNumber, *req.EpisodeNumber, *req.ShowId),
			})
			return
		}
		if err := s.db.LinkMediaFileToEpisode(ctx, id, ep.ID); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{
				Error:   "Failed to link media file to episode",
				Details: ptr(err.Error()),
			})
			return
		}
	} else if req.MovieId != nil && *req.MovieId > 0 {
		// 1. Ensure the movie metadata is synced
		if err := s.SyncMovie(ctx, *req.MovieId); err != nil {
			c.JSON(http.StatusBadGateway, ErrorResponse{
				Error: fmt.Sprintf("Failed to sync movie %d: %v", *req.MovieId, err),
			})
			return
		}

		// 2. Update media file link in DB and clear stale credits cache for the new title
		if err := s.db.UpdateMediaFileMatch(ctx, id, req.MovieId, "matched"); err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{
				Error:   "Failed to update media file match in database",
				Details: ptr(err.Error()),
			})
			return
		}
	} else {
		c.JSON(http.StatusBadRequest, ErrorResponse{
			Error: "Either movie_id or show_id + season_number + episode_number is required",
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

	if params.Type != nil && *params.Type == SearchTmdbMoviesParamsTypeTv {
		results, err := s.tmdbClient.SearchShows(c.Request.Context(), params.Query, year)
		if err != nil {
			c.JSON(http.StatusBadGateway, ErrorResponse{
				Error:   "Failed to search TMDB TV shows",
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
				Title:         r.Name,
				OriginalTitle: ptr(r.OriginalName),
				Overview:      ptr(r.Overview),
				ReleaseDate:   r.FirstAirDate,
				PosterUrl:     posterURL,
				VoteAverage:   ptr(float32(r.VoteAverage)),
			})
		}
		c.JSON(http.StatusOK, out)
		return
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
