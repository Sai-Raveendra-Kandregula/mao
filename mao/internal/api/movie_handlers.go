package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"mao/internal/db"
	"mao/internal/mediainfo"
	"mao/internal/recommendations"
	"mao/internal/tmdb"
)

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
	s.invalidateRecsCache(profile.ID)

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
	s.invalidateRecsCache(profile.ID)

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
		posterURL     string
		widePosterURL string
		backdropURL   string
		logoURL       string
		wg            sync.WaitGroup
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

	// Download wide poster
	if fetched.WidePosterPath != "" {
		wg.Add(1)
		go func() {
			defer wg.Done()
			fullPoster := "https://image.tmdb.org/t/p/w780" + fetched.WidePosterPath
			pURL, err := s.mediaStore.SaveMovieImage(ctx, fullPoster, id, "poster-wide.jpg")
			if err == nil {
				widePosterURL = pURL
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
		WidePosterUrl:  ptr(widePosterURL),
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
