package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	ginmiddleware "github.com/oapi-codegen/gin-middleware"

	"mao/internal/db"
	"mao/internal/media"
	"mao/internal/tmdb"
)

type Server struct {
	db         *db.DB
	mediaStore *media.Storage
	tmdbClient *tmdb.Client
}

func NewServer(database *db.DB, mediaStore *media.Storage, tmdbClient *tmdb.Client) *Server {
	return &Server{
		db:         database,
		mediaStore: mediaStore,
		tmdbClient: tmdbClient,
	}
}

// GetMovies handles GET /api/movies
func (s *Server) GetMovies(c *gin.Context, params GetMoviesParams) {
	query := ""
	if params.Query != nil {
		query = *params.Query
	}
	limit := 50
	if params.Limit != nil {
		limit = *params.Limit
	}
	offset := 0
	if params.Offset != nil {
		offset = *params.Offset
	}

	rows, err := s.db.ListMovies(c.Request.Context(), query, limit, offset)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to list movies from database",
			Details: ptr(err.Error()),
		})
		return
	}

	summaries := make([]MovieSummary, 0, len(rows))
	for _, r := range rows {
		var img MovieImages
		if r.ImagesJSON != "" {
			_ = json.Unmarshal([]byte(r.ImagesJSON), &img)
		}
		summaries = append(summaries, MovieSummary{
			Id:          r.ID,
			Title:       r.Title,
			Overview:    r.Overview,
			ReleaseDate: r.ReleaseDate,
			VoteAverage: ptr(float32(r.VoteAverage)),
			Images:      img,
		})
	}

	c.JSON(http.StatusOK, summaries)
}

// GetMovieById handles GET /api/movies/{id}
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

	c.JSON(http.StatusOK, movie)
}

// SyncMovieById handles POST /api/movies/{id}/sync
func (s *Server) SyncMovieById(c *gin.Context, id int) {
	ctx := c.Request.Context()

	if s.tmdbClient == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "TMDB client not configured",
			Details: ptr("Please set the TMDB_TOKEN environment variable on the backend server"),
		})
		return
	}

	// 1. Fetch complete data from TMDB
	fetched, err := s.tmdbClient.FetchMovieComplete(ctx, id)
	if err != nil {
		c.JSON(http.StatusBadGateway, ErrorResponse{
			Error:   fmt.Sprintf("Failed to fetch movie %d from TMDB", id),
			Details: ptr(err.Error()),
		})
		return
	}

	// 2. Download media assets concurrently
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
			lURL, err := s.mediaStore.SaveMovieImage(ctx, fullLogo, id, "logo.png")
			if err == nil {
				logoURL = lURL
			}
		}()
	}

	// Concurrently download cast and crew profile images (indexed by person ID, not nested under movie)
	type personTask struct {
		isCast   bool
		index    int
		personID int
		path     string
	}

	var personTasks []personTask
	for i, cItem := range fetched.Credits.Cast {
		// Download top 30 cast members with profile pictures
		if cItem.ProfilePath != nil && *cItem.ProfilePath != "" && cItem.Order < 30 {
			personTasks = append(personTasks, personTask{
				isCast:   true,
				index:    i,
				personID: cItem.ID,
				path:     *cItem.ProfilePath,
			})
		}
	}

	for i, crItem := range fetched.Credits.Crew {
		// Download key crew (directors, writers, or first 15 crew members with pictures)
		if crItem.ProfilePath != nil && *crItem.ProfilePath != "" && (i < 15 || strings.EqualFold(crItem.Job, "Director") || strings.EqualFold(crItem.Job, "Screenplay")) {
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
		sem := make(chan struct{}, 8) // max 8 concurrent downloads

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

	// 3. Extract certification & release date
	releaseDate, cert := tmdb.ExtractCertification(&fetched.Detail, "IN")

	// 4. Construct Cast and Crew
	cast := make([]CastMember, 0, len(fetched.Credits.Cast))
	for i, cItem := range fetched.Credits.Cast {
		var profileURL *string
		if u, ok := castProfileURLs[i]; ok {
			profileURL = ptr(u)
		}
		cast = append(cast, CastMember{
			Id:           cItem.ID,
			Name:         cItem.Name,
			OriginalName: ptr(cItem.OriginalName),
			Character:    cItem.Character,
			Order:        ptr(cItem.Order),
			ProfilePath:  cItem.ProfilePath,
			ProfileUrl:   profileURL,
		})
	}

	crew := make([]CrewMember, 0, len(fetched.Credits.Crew))
	for i, crItem := range fetched.Credits.Crew {
		var profileURL *string
		if u, ok := crewProfileURLs[i]; ok {
			profileURL = ptr(u)
		}
		crew = append(crew, CrewMember{
			Id:           crItem.ID,
			Name:         crItem.Name,
			OriginalName: ptr(crItem.OriginalName),
			Department:   ptr(crItem.Department),
			Job:          crItem.Job,
			ProfilePath:  crItem.ProfilePath,
			ProfileUrl:   profileURL,
		})
	}

	genres := make([]Genre, 0, len(fetched.Detail.Genres))
	for _, g := range fetched.Detail.Genres {
		genres = append(genres, Genre{
			Id:   g.ID,
			Name: g.Name,
		})
	}

	movieImages := MovieImages{
		PosterUrl:   ptr(posterURL),
		BackdropUrl: ptr(backdropURL),
		LogoUrl:     ptr(logoURL),
	}

	movie := MovieDetails{
		Id:            fetched.Detail.ID,
		Title:         fetched.Detail.Title,
		OriginalTitle: ptr(fetched.Detail.OriginalTitle),
		Overview:      fetched.Detail.Overview,
		ReleaseDate:   releaseDate,
		Certification: ptr(cert),
		Runtime:       ptr(fetched.Detail.Runtime),
		Tagline:       ptr(fetched.Detail.Tagline),
		Status:        ptr(fetched.Detail.Status),
		VoteAverage:   ptr(float32(fetched.Detail.VoteAverage)),
		VoteCount:     ptr(fetched.Detail.VoteCount),
		Genres:        genres,
		Images:        movieImages,
		Cast:          cast,
		Crew:          crew,
		SyncedAt:      ptr(time.Now().UTC().Format(time.RFC3339)),
	}

	// 5. Store synthesized JSON in SQLite (which updates STORED generated columns)
	var rawMap map[string]interface{}
	bytes, _ := json.Marshal(movie)
	_ = json.Unmarshal(bytes, &rawMap)
	// Also retain full credits in rawMap for SQLite json queries
	rawMap["credits"] = map[string]interface{}{
		"cast": cast,
		"crew": crew,
	}

	if err := s.db.SaveMovie(ctx, id, rawMap); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{
			Error:   "Failed to save synced movie to database",
			Details: ptr(err.Error()),
		})
		return
	}

	c.JSON(http.StatusOK, movie)
}

// SetupRouter configures Gin router with CORS, static images, OpenAPI validation, and API routes
func SetupRouter(s *Server, mediaDir string) (*gin.Engine, error) {
	r := gin.Default()

	// CORS config
	r.Use(cors.New(cors.Config{
		AllowAllOrigins:  true,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization"},
		ExposeHeaders:    []string{"Content-Length"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	// Static images serving with immutable Cache-Control
	r.Use(func(c *gin.Context) {
		if strings.HasPrefix(c.Request.URL.Path, "/images/") {
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
		}
		c.Next()
	})
	r.Static("/images", mediaDir)

	// kin-openapi runtime validation
	swagger, err := GetSwagger()
	if err != nil {
		return nil, fmt.Errorf("failed to load embedded OpenAPI spec: %w", err)
	}
	swagger.Servers = nil // allow requests to any server/port
	r.Use(ginmiddleware.OapiRequestValidator(swagger))

	// Register generated Gin routes
	RegisterHandlers(r, s)

	return r, nil
}

func ptr[T any](v T) *T {
	return &v
}
