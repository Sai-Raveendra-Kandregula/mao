package db

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func TestDBAuthConfigUserProfileSessionCRUD(t *testing.T) {
	ctx := context.Background()
	database, err := Open(filepath.Join(t.TempDir(), "crud.db"))
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer database.Close()

	// Config helpers
	if days := database.GetWatchAgainCooldownDays(ctx); days != 7 {
		t.Fatalf("expected default cooldown 7, got %d", days)
	}
	_ = database.SetConfig(ctx, "watch_again_cooldown_days", "14")
	if days := database.GetWatchAgainCooldownDays(ctx); days != 14 {
		t.Fatalf("expected cooldown 14, got %d", days)
	}
	if database.GetShowSingleItemCollections(ctx) {
		t.Fatalf("expected false by default")
	}
	_ = database.SetConfig(ctx, "show_single_item_collections", "true")
	if !database.GetShowSingleItemCollections(ctx) {
		t.Fatalf("expected true after SetConfig")
	}

	// NormalizeSubtitlePreferences
	norm := NormalizeSubtitlePreferences(&SubtitlePreferences{
		Style:              "invalid",
		BgTransparency:     999,
		PreferredLanguages: []string{"en", "ja"},
		PreferSDH:          true,
	})
	if norm.Style != "white_on_black" || norm.BgTransparency != 100 || len(norm.PreferredLanguages) != 2 || !norm.PreferSDH {
		t.Fatalf("unexpected normalized prefs: %+v", norm)
	}

	// Admin setup & users
	if _, _, err := database.CreateAdminSetup(ctx, "Mao", "admin", "hash1", "Owner", nil); err != nil {
		t.Fatalf("CreateAdminSetup failed: %v", err)
	}
	adminUser, err := database.GetUserByUsername(ctx, "admin")
	if err != nil || adminUser.Username != "admin" {
		t.Fatalf("GetUserByUsername failed: %+v, %v", adminUser, err)
	}
	byID, err := database.GetUserByID(ctx, adminUser.ID)
	if err != nil || byID.ID != adminUser.ID {
		t.Fatalf("GetUserByID failed: %+v, %v", byID, err)
	}
	if _, err := database.GetUserByUsername(ctx, "missing"); err != ErrNotFound {
		t.Fatalf("expected ErrNotFound, got %v", err)
	}

	// Cannot demote last admin
	f := false
	if err := database.UpdateUser(ctx, adminUser.ID, nil, &f); err != ErrCannotDeleteLastAdmin {
		t.Fatalf("expected ErrCannotDeleteLastAdmin, got %v", err)
	}
	newHash := "hash2"
	if err := database.UpdateUser(ctx, adminUser.ID, &newHash, nil); err != nil {
		t.Fatalf("UpdateUser password failed: %v", err)
	}

	u2, err := database.CreateUser(ctx, "member", "hash3", false)
	if err != nil {
		t.Fatalf("CreateUser failed: %v", err)
	}
	tr := true
	if err := database.UpdateUser(ctx, u2.ID, &newHash, &tr); err != nil {
		t.Fatalf("UpdateUser both failed: %v", err)
	}

	// Profiles
	p2, err := database.CreateProfile(ctx, "Kids", "#111111", "smile", false, nil)
	if err != nil {
		t.Fatalf("CreateProfile failed: %v", err)
	}
	updatedName := "Teens"
	if err := database.UpdateProfile(ctx, p2.ID, &updatedName, nil, nil, nil, nil, false, norm); err != nil {
		t.Fatalf("UpdateProfile failed: %v", err)
	}

	// Sessions
	if err := database.CreateSession(ctx, "tok-valid", adminUser.ID, &p2.ID, "Chrome", "web", "127.0.0.1", time.Now().Add(time.Hour)); err != nil {
		t.Fatalf("CreateSession failed: %v", err)
	}
	sess, u, prof, err := database.GetSession(ctx, "tok-valid")
	if err != nil || sess.ID != "tok-valid" || u.ID != adminUser.ID || prof == nil || prof.Name != "Teens" {
		t.Fatalf("GetSession failed: sess=%+v u=%+v prof=%+v err=%v", sess, u, prof, err)
	}

	profiles, _ := database.ListProfiles(ctx)
	if err := database.UpdateSessionProfile(ctx, "tok-valid", &profiles[0].ID); err != nil {
		t.Fatalf("UpdateSessionProfile failed: %v", err)
	}
	if err := database.DeleteProfileSessions(ctx, profiles[0].ID); err != nil {
		t.Fatalf("DeleteProfileSessions failed: %v", err)
	}
	if err := database.DeleteSession(ctx, "tok-valid"); err != nil {
		t.Fatalf("DeleteSession failed: %v", err)
	}

	// Expired session auto-deletes
	_ = database.CreateSession(ctx, "tok-exp", adminUser.ID, nil, "TV", "webos", "127.0.0.1", time.Now().Add(-time.Hour))
	if _, _, _, err := database.GetSession(ctx, "tok-exp"); err != ErrNotFound {
		t.Fatalf("expected ErrNotFound for expired session, got %v", err)
	}

	if err := database.DeleteProfile(ctx, p2.ID); err != nil {
		t.Fatalf("DeleteProfile failed: %v", err)
	}
}

func TestDBMoviesLibrariesMediaCollectionsCRUD(t *testing.T) {
	ctx := context.Background()
	database, err := Open(filepath.Join(t.TempDir(), "media.db"))
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer database.Close()

	lib, err := database.CreateLibrary(ctx, "Movies", "/media/movies")
	if err != nil {
		t.Fatalf("CreateLibrary failed: %v", err)
	}
	if err := database.UpdateLibraryLastScanned(ctx, lib.ID); err != nil {
		t.Fatalf("UpdateLibraryLastScanned failed: %v", err)
	}
	libs, err := database.ListLibraries(ctx)
	if err != nil || len(libs) != 1 {
		t.Fatalf("ListLibraries failed: %+v, %v", libs, err)
	}

	// Save movie & media file
	movieData := map[string]interface{}{
		"id":           550,
		"title":        "Fight Club",
		"overview":     "First rule",
		"release_date": "1999-10-15",
		"vote_average": 8.4,
		"genres":       []string{"Drama"},
		"images":       map[string]interface{}{"backdrop_url": "/b.jpg", "logo_url": "/l.png"},
	}
	if err := database.SaveMovie(ctx, 550, movieData); err != nil {
		t.Fatalf("SaveMovie failed: %v", err)
	}
	raw, err := database.GetMovieRaw(ctx, 550)
	if err != nil || len(raw) == 0 {
		t.Fatalf("GetMovieRaw failed: %v", err)
	}
	if missing, err := database.GetMovieRaw(ctx, 999999); err != nil || missing != nil {
		t.Fatalf("expected nil, nil for missing movie raw, got %v, %v", missing, err)
	}

	mf := &MediaFile{
		LibraryID:       lib.ID,
		FilePath:        "/media/movies/fight-club.mkv",
		FileName:        "fight-club.mkv",
		FileSize:        4000000,
		Extension:       ".mkv",
		ModTime:         time.Now(),
		ParsedTitle:     "Fight Club",
		MatchStatus:     "unmatched",
		DurationSeconds: 8340,
		Resolution:      "1080p",
		VideoCodec:      "h264",
		AudioCodec:      "ac3",
		AudioChannels:   "5.1",
		ChaptersJSON:    `[]`,
	}
	if err := database.UpsertMediaFile(ctx, mf); err != nil {
		t.Fatalf("UpsertMediaFile failed: %v", err)
	}

	unmatched, total, err := database.GetUnmatchedMediaFiles(ctx, 10, 0)
	if err != nil || total != 1 || len(unmatched) != 1 {
		t.Fatalf("GetUnmatchedMediaFiles failed: total=%d len=%d err=%v", total, len(unmatched), err)
	}

	movieID := 550
	if err := database.UpdateMediaFileMatch(ctx, mf.ID, &movieID, "matched"); err != nil {
		t.Fatalf("UpdateMediaFileMatch failed: %v", err)
	}
	if err := database.UpdateMediaFileChapters(ctx, mf.ID, `[{"index":1,"title":"Intro","start_seconds":0,"end_seconds":60}]`); err != nil {
		t.Fatalf("UpdateMediaFileChapters failed: %v", err)
	}
	if _, err := database.GetMediaFileByID(ctx, mf.ID); err != nil {
		t.Fatalf("GetMediaFileByID failed: %v", err)
	}
	if _, err := database.GetMediaFileByPath(ctx, "/media/movies/fight-club.mkv"); err != nil {
		t.Fatalf("GetMediaFileByPath failed: %v", err)
	}
	if files, err := database.GetMediaFilesForMovie(ctx, 550); err != nil || len(files) != 1 {
		t.Fatalf("GetMediaFilesForMovie failed: %+v, %v", files, err)
	}
	if paths, err := database.GetMediaFilePathsByLibrary(ctx, lib.ID); err != nil || len(paths) != 1 {
		t.Fatalf("GetMediaFilePathsByLibrary failed: %+v, %v", paths, err)
	}

	if featured, err := database.ListFeaturedMoviesRaw(ctx, 5); err != nil || len(featured) != 1 {
		t.Fatalf("ListFeaturedMoviesRaw failed: len=%d err=%v", len(featured), err)
	}
	if listed, err := database.ListMovies(ctx, "Fight", nil, "rating", 10, 0); err != nil || len(listed) != 1 {
		t.Fatalf("ListMovies failed: len=%d err=%v", len(listed), err)
	}

	// Collections
	colID, err := database.UpsertTMDBCollection(ctx, 100, "Test Collection", "Overview", "/p.jpg", "/b.jpg")
	if err != nil {
		t.Fatalf("UpsertTMDBCollection failed: %v", err)
	}
	if err := database.AddMovieToCollection(ctx, 550, colID, 1); err != nil {
		t.Fatalf("AddMovieToCollection failed: %v", err)
	}
	if cols, err := database.GetCollectionsForMovie(ctx, 550); err != nil || len(cols) != 1 {
		t.Fatalf("GetCollectionsForMovie failed: %+v, %v", cols, err)
	}
	if cols, err := database.ListCollections(ctx, true); err != nil || len(cols) != 1 {
		t.Fatalf("ListCollections failed: %+v, %v", cols, err)
	}
	if col, movies, err := database.GetCollectionByID(ctx, colID); err != nil || col == nil || len(movies) != 1 {
		t.Fatalf("GetCollectionByID failed: col=%+v movies=%d err=%v", col, len(movies), err)
	}

	// ClearMediaFileCredits + DeleteMediaFileByPath + DeleteLibrary
	if err := database.ClearMediaFileCredits(ctx, mf.ID); err != nil {
		t.Fatalf("ClearMediaFileCredits failed: %v", err)
	}
	if err := database.DeleteMediaFileByPath(ctx, "/media/movies/fight-club.mkv"); err != nil {
		t.Fatalf("DeleteMediaFileByPath failed: %v", err)
	}
	if err := database.DeleteLibrary(ctx, lib.ID); err != nil {
		t.Fatalf("DeleteLibrary failed: %v", err)
	}
}
