package db

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"
	"time"
)

func TestShowsMigrationAndCRUD(t *testing.T) {
	ctx := context.Background()
	database, err := Open(filepath.Join(t.TempDir(), "shows.db"))
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer database.Close()

	// 1. Library types: default 'movie', explicit 'tv', reject invalid
	movieLib, err := database.CreateLibrary(ctx, "Movies", "/media/movies")
	if err != nil {
		t.Fatalf("CreateLibrary failed: %v", err)
	}
	if movieLib.Type != LibraryTypeMovie {
		t.Fatalf("expected default library type %q, got %q", LibraryTypeMovie, movieLib.Type)
	}

	tvLib, err := database.CreateLibraryWithType(ctx, "TV Shows", "/media/tv", LibraryTypeTV)
	if err != nil {
		t.Fatalf("CreateLibraryWithType failed: %v", err)
	}
	if tvLib.Type != LibraryTypeTV {
		t.Fatalf("expected library type %q, got %q", LibraryTypeTV, tvLib.Type)
	}

	if _, err := database.CreateLibraryWithType(ctx, "Bad", "/media/bad", "music"); err == nil {
		t.Fatalf("expected error for invalid library type")
	}

	// 2. Upsert & Get Show
	showPayload := json.RawMessage(`{
		"id": 1399,
		"name": "Game of Thrones",
		"overview": "Seven noble families fight for control.",
		"first_air_date": "2011-04-17",
		"number_of_seasons": 8,
		"number_of_episodes": 73,
		"poster_path": "/got.jpg",
		"backdrop_path": "/got-bg.jpg",
		"credits": {
			"cast": [{"id": 101, "name": "Emilia Clarke"}],
			"crew": [{"id": 102, "name": "David Benioff"}]
		}
	}`)
	if err := database.UpsertShow(ctx, 1399, showPayload); err != nil {
		t.Fatalf("UpsertShow failed: %v", err)
	}

	show, err := database.GetShow(ctx, 1399)
	if err != nil || show == nil {
		t.Fatalf("GetShow failed: %+v, err=%v", show, err)
	}
	if show.Name != "Game of Thrones" || show.FirstAirDate != "2011-04-17" {
		t.Fatalf("unexpected show fields: %+v", show)
	}

	// 3. Upsert Seasons & Episodes
	s1ID, err := database.UpsertSeason(ctx, &Season{
		ShowID:       1399,
		SeasonNumber: 1,
		Name:         "Season 1",
		Overview:     "Winter is coming.",
		PosterPath:   "/s1.jpg",
		AirDate:      "2011-04-17",
		EpisodeCount: 10,
		Data:         json.RawMessage(`{"id": 3624, "season_number": 1}`),
	})
	if err != nil || s1ID == 0 {
		t.Fatalf("UpsertSeason s1 failed: id=%d, err=%v", s1ID, err)
	}
	s2ID, err := database.UpsertSeason(ctx, &Season{
		ShowID:       1399,
		SeasonNumber: 2,
		Name:         "Season 2",
		AirDate:      "2012-04-01",
		EpisodeCount: 10,
		Data:         json.RawMessage(`{"id": 3625, "season_number": 2}`),
	})
	if err != nil || s2ID == 0 {
		t.Fatalf("UpsertSeason s2 failed: id=%d, err=%v", s2ID, err)
	}

	ep1ID, err := database.UpsertEpisode(ctx, &Episode{
		ShowID:        1399,
		SeasonID:      s1ID,
		SeasonNumber:  1,
		EpisodeNumber: 1,
		Name:          "Winter Is Coming",
		Overview:      "Eddard Stark is torn.",
		StillPath:     "/s1e1.jpg",
		AirDate:       "2011-04-17",
		Runtime:       62,
		Data:          json.RawMessage(`{"id": 63056, "episode_number": 1}`),
	})
	if err != nil || ep1ID == 0 {
		t.Fatalf("UpsertEpisode s1e1 failed: id=%d, err=%v", ep1ID, err)
	}
	ep2ID, err := database.UpsertEpisode(ctx, &Episode{
		ShowID:        1399,
		SeasonID:      s1ID,
		SeasonNumber:  1,
		EpisodeNumber: 2,
		Name:          "The Kingsroad",
		Runtime:       56,
		Data:          json.RawMessage(`{"id": 63057, "episode_number": 2}`),
	})
	if err != nil || ep2ID == 0 {
		t.Fatalf("UpsertEpisode s1e2 failed: id=%d, err=%v", ep2ID, err)
	}
	ep3ID, err := database.UpsertEpisode(ctx, &Episode{
		ShowID:        1399,
		SeasonID:      s2ID,
		SeasonNumber:  2,
		EpisodeNumber: 1,
		Name:          "The North Remembers",
		Runtime:       53,
		Data:          json.RawMessage(`{"id": 63066, "episode_number": 1}`),
	})
	if err != nil || ep3ID == 0 {
		t.Fatalf("UpsertEpisode s2e1 failed: id=%d, err=%v", ep3ID, err)
	}

	// 4. Link media files to episodes
	mf1 := &MediaFile{
		LibraryID: tvLib.ID,
		FilePath:  "/media/tv/GoT/S01E01.mkv",
		FileName:  "S01E01.mkv",
		FileSize:  1024,
		Extension: ".mkv",
		ModTime:   time.Now(),
	}
	if err := database.UpsertMediaFile(ctx, mf1); err != nil {
		t.Fatalf("UpsertMediaFile mf1 failed: %v", err)
	}
	if err := database.LinkMediaFileToEpisode(ctx, mf1.ID, ep1ID); err != nil {
		t.Fatalf("LinkMediaFileToEpisode mf1 failed: %v", err)
	}
	mf2 := &MediaFile{
		LibraryID: tvLib.ID,
		FilePath:  "/media/tv/GoT/S01E02.mkv",
		FileName:  "S01E02.mkv",
		FileSize:  1024,
		Extension: ".mkv",
		ModTime:   time.Now(),
	}
	if err := database.UpsertMediaFile(ctx, mf2); err != nil {
		t.Fatalf("UpsertMediaFile mf2 failed: %v", err)
	}
	if err := database.LinkMediaFileToEpisode(ctx, mf2.ID, ep2ID); err != nil {
		t.Fatalf("LinkMediaFileToEpisode mf2 failed: %v", err)
	}
	mf3 := &MediaFile{
		LibraryID: tvLib.ID,
		FilePath:  "/media/tv/GoT/S02E01.mkv",
		FileName:  "S02E01.mkv",
		FileSize:  1024,
		Extension: ".mkv",
		ModTime:   time.Now(),
	}
	if err := database.UpsertMediaFile(ctx, mf3); err != nil {
		t.Fatalf("UpsertMediaFile mf3 failed: %v", err)
	}
	if err := database.LinkMediaFileToEpisode(ctx, mf3.ID, ep3ID); err != nil {
		t.Fatalf("LinkMediaFileToEpisode mf3 failed: %v", err)
	}

	files, err := database.GetMediaFilesByEpisode(ctx, ep1ID)
	if err != nil || len(files) != 1 || files[0].ID != mf1.ID {
		t.Fatalf("GetMediaFilesByEpisode failed: %+v, err=%v", files, err)
	}

	// ListShows should only return shows with matched media files
	shows, err := database.ListShows(ctx)
	if err != nil || len(shows) != 1 || shows[0].ID != 1399 {
		t.Fatalf("ListShows failed: %+v, err=%v", shows, err)
	}

	searchable, err := database.ListSearchableShows(ctx)
	if err != nil || len(searchable) != 1 || searchable[0].ID != 1399 {
		t.Fatalf("ListSearchableShows failed: %+v, err=%v", searchable, err)
	}

	// 5. Watch progress & Next-Up (show-level Continue Watching)
	_, prof, err := database.CreateAdminSetup(ctx, "Mao", "admin", "hash", "Owner", nil)
	if err != nil {
		t.Fatalf("CreateAdminSetup failed: %v", err)
	}

	// In-progress S01E01 -> NextUp returns S01E01
	if err := database.UpsertEpisodeWatchProgress(ctx, prof.ID, ep1ID, &mf1.ID, nil, nil, 600, 3600, false); err != nil {
		t.Fatalf("UpsertEpisodeWatchProgress ep1 failed: %v", err)
	}
	nextUp, err := database.GetShowNextUpEpisode(ctx, prof.ID, 1399)
	if err != nil || nextUp == nil || nextUp.Episode.ID != ep1ID || nextUp.PositionSeconds != 600 {
		t.Fatalf("expected S01E01 in-progress, got %+v, err=%v", nextUp, err)
	}

	// Complete S01E01 -> NextUp advances to S01E02 (unwatched, has media file)
	if err := database.UpsertEpisodeWatchProgress(ctx, prof.ID, ep1ID, &mf1.ID, nil, nil, 3550, 3600, true); err != nil {
		t.Fatalf("UpsertEpisodeWatchProgress ep1 complete failed: %v", err)
	}
	nextUp, err = database.GetShowNextUpEpisode(ctx, prof.ID, 1399)
	if err != nil || nextUp == nil || nextUp.Episode.ID != ep2ID || nextUp.PositionSeconds != 0 {
		t.Fatalf("expected S01E02 next up, got %+v, err=%v", nextUp, err)
	}

	// Complete S01E02 -> NextUp advances across season to S02E01
	if err := database.UpsertEpisodeWatchProgress(ctx, prof.ID, ep2ID, &mf2.ID, nil, nil, 3300, 3360, true); err != nil {
		t.Fatalf("UpsertEpisodeWatchProgress ep2 complete failed: %v", err)
	}
	nextUp, err = database.GetShowNextUpEpisode(ctx, prof.ID, 1399)
	if err != nil || nextUp == nil || nextUp.Episode.ID != ep3ID {
		t.Fatalf("expected S02E01 next up across season, got %+v, err=%v", nextUp, err)
	}

	// Complete S02E01 (last available) -> NextUp is nil
	if err := database.UpsertEpisodeWatchProgress(ctx, prof.ID, ep3ID, &mf3.ID, nil, nil, 3100, 3180, true); err != nil {
		t.Fatalf("UpsertEpisodeWatchProgress ep3 complete failed: %v", err)
	}
	nextUp, err = database.GetShowNextUpEpisode(ctx, prof.ID, 1399)
	if err != nil || nextUp != nil {
		t.Fatalf("expected nil next up after finishing all episodes, got %+v, err=%v", nextUp, err)
	}

	// 6. Show reactions & watchlist
	if err := database.SetShowReaction(ctx, prof.ID, 1399, "love"); err != nil {
		t.Fatalf("SetShowReaction failed: %v", err)
	}
	react, err := database.GetShowReaction(ctx, prof.ID, 1399)
	if err != nil || react != "love" {
		t.Fatalf("GetShowReaction failed: %q, err=%v", react, err)
	}

	if err := database.AddToWatchlist(ctx, prof.ID, WatchlistItemTypeShow, 1399); err != nil {
		t.Fatalf("AddToWatchlist show failed: %v", err)
	}
	wlShows, err := database.ListWatchlistShows(ctx, prof.ID)
	if err != nil || len(wlShows) != 1 || wlShows[0].ID != 1399 {
		t.Fatalf("ListWatchlistShows failed: %+v, err=%v", wlShows, err)
	}

	// 7. GetEpisodeWatchProgress, ListEpisodeWatchProgressBySeason, ListContinueWatchingShowIDs
	epProg, err := database.GetEpisodeWatchProgress(ctx, prof.ID, ep1ID)
	if err != nil || epProg == nil || !epProg.Completed {
		t.Fatalf("GetEpisodeWatchProgress failed: %+v, err=%v", epProg, err)
	}
	s1Prog, err := database.ListEpisodeWatchProgressBySeason(ctx, prof.ID, s1ID)
	if err != nil || len(s1Prog) != 2 {
		t.Fatalf("ListEpisodeWatchProgressBySeason expected 2 rows, got %+v, err=%v", s1Prog, err)
	}
	cwIDs, err := database.ListContinueWatchingShowIDs(ctx, prof.ID, 10)
	if err != nil || len(cwIDs) != 1 || cwIDs[0] != 1399 {
		t.Fatalf("ListContinueWatchingShowIDs failed: %+v, err=%v", cwIDs, err)
	}
	batchNU, err := database.BatchGetShowNextUpEpisodes(ctx, prof.ID, []int{1399})
	if err != nil {
		t.Fatalf("BatchGetShowNextUpEpisodes failed: %v", err)
	}
	if _, ok := batchNU[1399]; ok {
		t.Fatalf("expected nil/absent next up after finishing all episodes in batch, got %+v", batchNU[1399])
	}
	// Mark latest episode (ep3) incomplete -> batch returns ep3 at 120s
	if err := database.UpsertEpisodeWatchProgress(ctx, prof.ID, ep3ID, &mf3.ID, nil, nil, 120, 3180, false); err != nil {
		t.Fatal(err)
	}
	batchNU, err = database.BatchGetShowNextUpEpisodes(ctx, prof.ID, []int{1399})
	if err != nil || batchNU[1399] == nil || batchNU[1399].Episode.ID != ep3ID || batchNU[1399].PositionSeconds != 120 {
		t.Fatalf("expected ep3 at 120s from BatchGetShowNextUpEpisodes, got %+v, err=%v", batchNU[1399], err)
	}
}
