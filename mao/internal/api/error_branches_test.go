package api

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
)

func TestAPIErrorAndEdgeBranches(t *testing.T) {
	gin.SetMode(gin.TestMode)
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer database.Close()

	ctx := context.Background()
	user, prof, err := database.CreateAdminSetup(ctx, "admin", "secret123", "Admin", "#fff", nil)
	if err != nil {
		t.Fatal(err)
	}
	tok := "admin-tok"
	if err := database.CreateSession(ctx, tok, user.ID, &prof.ID, "dev", "web", "127.0.0.1", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	srv := NewServer(database, nil, nil)
	r, err := SetupRouter(srv, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	req := func(method, path, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		var rBody *bytes.Reader
		if body != "" {
			rBody = bytes.NewReader([]byte(body))
		} else {
			rBody = bytes.NewReader(nil)
		}
		httpReq := httptest.NewRequest(method, path, rBody)
		httpReq.Header.Set("Authorization", "Bearer "+tok)
		httpReq.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, httpReq)
		return w
	}

	// SetupServer when already setup -> 400/409
	if w := req(http.MethodPost, "/api/auth/setup", `{"username":"x","password":"secret123","profile_name":"X"}`); w.Code != http.StatusBadRequest && w.Code != http.StatusConflict {
		t.Fatalf("expected 400/409 on repeat setup, got %d", w.Code)
	}

	// CreateUser: bad JSON -> 400, short password -> 400, duplicate username -> 409
	if w := req(http.MethodPost, "/api/users", `{bad`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", w.Code)
	}
	if w := req(http.MethodPost, "/api/users", `{"username":"u2","password":"12"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 short pw, got %d", w.Code)
	}
	if w := req(http.MethodPost, "/api/users", `{"username":"admin","password":"secret123"}`); w.Code != http.StatusBadRequest && w.Code != http.StatusConflict {
		t.Fatalf("expected 400/409 duplicate user, got %d", w.Code)
	}

	// UpdateUser / DeleteUser: missing ID -> 500 resource not found / 404, self-delete -> 400
	if w := req(http.MethodPatch, "/api/users/99999", `{"username":"x"}`); w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 resource not found updating missing user, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodDelete, "/api/users/99999", ""); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 delete missing user, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodDelete, "/api/users/"+itoa(user.ID), ""); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 self-delete, got %d", w.Code)
	}

	// CreateProfile / UpdateProfile / DeleteProfile / SelectProfile error branches
	if w := req(http.MethodPost, "/api/profiles", `{bad`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 create profile, got %d", w.Code)
	}
	if w := req(http.MethodPatch, "/api/profiles/99999", `{"name":"Ghost"}`); w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 resource not found updating missing profile, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodDelete, "/api/profiles/99999", ""); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 deleting missing profile, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodPost, "/api/profiles/99999/select", `{}`); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 select missing profile, got %d", w.Code)
	}

	// Watch progress & reactions & watchlist error/missing branches
	if w := req(http.MethodGet, "/api/user/progress/99999", ""); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 GetMovieWatchProgress, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/movies/10/reaction", `{bad`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 invalid reaction JSON, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/movies/10/reaction", `{"reaction":"invalid"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 invalid reaction value, got %d", w.Code)
	}
	if w := req(http.MethodDelete, "/api/movies/10/reaction", ""); w.Code != http.StatusOK {
		t.Fatalf("expected 200 delete reaction, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/movies/99999/watchlist", ""); w.Code != http.StatusOK {
		t.Fatalf("expected 200 watchlist add, got %d", w.Code)
	}
	if w := req(http.MethodDelete, "/api/movies/99999/watchlist", ""); w.Code != http.StatusOK {
		t.Fatalf("expected 200 watchlist remove, got %d", w.Code)
	}

	// Libraries & unmatch error branches
	if w := req(http.MethodPost, "/api/libraries", `{bad`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 create library bad JSON, got %d", w.Code)
	}
	if w := req(http.MethodPost, "/api/libraries", `{"name":"Bad","path":"/nonexistent/mao/path"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 create library bad path, got %d", w.Code)
	}
	if w := req(http.MethodDelete, "/api/libraries/99999", ""); w.Code != http.StatusNoContent {
		t.Fatalf("expected 204 delete missing library, got %d", w.Code)
	}
	if w := req(http.MethodPost, "/api/media/99999/unmatch", ""); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 unmatch missing media, got %d", w.Code)
	}

	// Credits & Label handler branches
	tmp := t.TempDir()
	lib, err := database.CreateLibrary(ctx, "Movies", tmp)
	if err != nil {
		t.Fatal(err)
	}
	movieID := 550
	_ = database.SaveMovie(ctx, movieID, map[string]any{"id": movieID, "title": "Fight Club", "overview": "First rule."})
	mf := &db.MediaFile{
		LibraryID:       lib.ID,
		FilePath:        tmp + "/fc.mkv",
		FileName:        "fc.mkv",
		Extension:       ".mkv",
		MovieID:         &movieID,
		MatchStatus:     "matched",
		DurationSeconds: 7200,
		ChaptersJSON:    `[{"index":1,"title":"Opening","start_seconds":0,"end_seconds":6800},{"index":2,"title":"End Credits","start_seconds":6800,"end_seconds":7200}]`,
	}
	if err := database.UpsertMediaFile(ctx, mf); err != nil {
		t.Fatal(err)
	}
	mfs, _ := database.GetMediaFilesForMovie(ctx, movieID)
	mfIDStr := itoa(mfs[0].ID)

	if w := req(http.MethodGet, "/api/media-files/99999/credits", ""); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 get credits, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/99999/credits", `{}`); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 put credits, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/"+mfIDStr+"/credits", `{bad`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 bad JSON credits, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/"+mfIDStr+"/credits", `{"credits_start_seconds":-5}`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 negative credits start, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/"+mfIDStr+"/credits", `{"credits_start_seconds":500,"credits_end_seconds":400}`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 end <= start, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/"+mfIDStr+"/credits", `{"credits_start_seconds":null}`); w.Code != http.StatusOK {
		t.Fatalf("expected 200 clear credits, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/"+mfIDStr+"/credits", `{"credits_start_seconds":6800,"credits_end_seconds":7150}`); w.Code != http.StatusOK {
		t.Fatalf("expected 200 set credits, got %d", w.Code)
	}
	if w := req(http.MethodPost, "/api/media-files/99999/credits/redetect", ""); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 redetect missing, got %d", w.Code)
	}
	if w := req(http.MethodPost, "/api/media-files/"+mfIDStr+"/credits/redetect", ""); w.Code != http.StatusOK {
		t.Fatalf("expected 200 redetect, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/99999/label", `{"label":"IMAX"}`); w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 label missing, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/"+mfIDStr+"/label", `{bad`); w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 bad JSON label, got %d", w.Code)
	}
	if w := req(http.MethodPut, "/api/media-files/"+mfIDStr+"/label", `{"label":"Theatrical"}`); w.Code != http.StatusOK {
		t.Fatalf("expected 200 set label, got %d", w.Code)
	}

	// Valid UpdateUser, CreateProfile, UpdateProfile, SelectProfile, UpdateServerConfig
	if w := req(http.MethodPost, "/api/users", `{"username":"bob","password":"secret123","is_admin":false}`); w.Code != http.StatusCreated && w.Code != http.StatusOK {
		t.Fatalf("expected 200/201 create user bob, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodPatch, "/api/users/2", `{"username":"bob2","is_admin":true,"password":"newpass123"}`); w.Code != http.StatusOK {
		t.Fatalf("expected 200 update user bob, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodPost, "/api/profiles", `{"name":"Kids","avatar_color":"#123456","avatar_icon":"smile","is_admin":false,"pin":"1234"}`); w.Code != http.StatusCreated && w.Code != http.StatusOK {
		t.Fatalf("expected 200/201 create profile Kids, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodPatch, "/api/profiles/2", `{"name":"Kids2","avatar_color":"#654321","avatar_icon":"star","is_admin":false,"clear_pin":true,"subtitle_preferences":{"style":"yellow_on_black","bg_transparency":40,"preferred_languages":["en"],"prefer_sdh":true}}`); w.Code != http.StatusOK {
		t.Fatalf("expected 200 update profile Kids, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodPost, "/api/profiles/2/select", `{}`); w.Code != http.StatusOK {
		t.Fatalf("expected 200 select profile 2, got %d %s", w.Code, w.Body.String())
	}
	if w := req(http.MethodPatch, "/api/config", `{"server_name":"Mao Test","completion_threshold_percent":85,"watch_again_cooldown_days":3,"show_single_item_collections":false}`); w.Code != http.StatusOK {
		t.Fatalf("expected 200 update server config, got %d %s", w.Code, w.Body.String())
	}
}
