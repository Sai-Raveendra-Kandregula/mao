package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"mao/internal/db"
)

func TestAuthAndUserProfileAPI(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory db: %v", err)
	}
	defer database.Close()

	imagesDir := t.TempDir()
	server := NewServer(database, nil, nil)
	router, err := SetupRouter(server, imagesDir)
	if err != nil {
		t.Fatalf("failed to setup router: %v", err)
	}

	// 1. Initial status: is_setup should be false
	{
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("GET", "/api/auth/status", nil)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for auth status, got %d", w.Code)
		}
		var res AuthStatusResponse
		_ = json.Unmarshal(w.Body.Bytes(), &res)
		if res.IsSetup {
			t.Fatalf("expected is_setup false, got true")
		}
	}

	// 2. Setup server with admin user and default profile
	var adminToken string
	{
		setupPayload := SetupServerRequest{
			ServerName:       "TestServer",
			AdminUsername:    "admin",
			AdminPassword:    "password123",
			AdminProfileName: "Owner",
		}
		b, _ := json.Marshal(setupPayload)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("POST", "/api/auth/setup", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for setup, got %d: %s", w.Code, w.Body.String())
		}
		var res AuthLoginResponse
		_ = json.Unmarshal(w.Body.Bytes(), &res)
		if res.Token == "" || res.User.Username != "admin" || !res.User.IsAdmin {
			t.Fatalf("unexpected setup response: %+v", res)
		}
		adminToken = res.Token
	}

	// 3. Second setup call must fail
	{
		setupPayload := SetupServerRequest{
			ServerName:       "TestServer",
			AdminUsername:    "admin2",
			AdminPassword:    "password123",
			AdminProfileName: "Owner2",
		}
		b, _ := json.Marshal(setupPayload)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("POST", "/api/auth/setup", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for repeated setup, got %d", w.Code)
		}
	}

	// 4. GET /api/auth/me with adminToken
	{
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("GET", "/api/auth/me", nil)
		req.Header.Set("Authorization", "Bearer "+adminToken)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for auth me, got %d: %s", w.Code, w.Body.String())
		}
		var me AuthMeResponse
		_ = json.Unmarshal(w.Body.Bytes(), &me)
		if me.User.Username != "admin" || me.ActiveProfile == nil || me.ActiveProfile.Name != "Owner" {
			t.Fatalf("unexpected me response: %+v", me)
		}
	}

	// 5. Admin creates standard user
	{
		userPayload := CreateUserRequest{
			Username: "member",
			Password: "userpassword",
			IsAdmin:  false,
		}
		b, _ := json.Marshal(userPayload)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("POST", "/api/users", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+adminToken)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for create user, got %d: %s", w.Code, w.Body.String())
		}
	}

	// 6. Member logs in
	var memberToken string
	{
		loginPayload := LoginRequest{
			Username: "member",
			Password: "userpassword",
		}
		b, _ := json.Marshal(loginPayload)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("POST", "/api/auth/login", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for member login, got %d: %s", w.Code, w.Body.String())
		}
		var res AuthLoginResponse
		_ = json.Unmarshal(w.Body.Bytes(), &res)
		if res.User.IsAdmin {
			t.Fatalf("expected member is_admin to be false")
		}
		memberToken = res.Token
	}

	// 7. Non-admin accessing admin route /api/users should be 403 Forbidden
	{
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("GET", "/api/users", nil)
		req.Header.Set("Authorization", "Bearer "+memberToken)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for member accessing /api/users, got %d", w.Code)
		}
	}

	// 8. Profiles: Admin creates a PIN-protected profile
	var pinProfileID int
	{
		pin := "1234"
		pPayload := CreateProfileRequest{
			Name:        "PrivateProfile",
			AvatarColor: "#10b981",
			Pin:         &pin,
		}
		b, _ := json.Marshal(pPayload)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("POST", "/api/profiles", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+memberToken)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for create profile, got %d: %s", w.Code, w.Body.String())
		}
		var p ProfileItem
		_ = json.Unmarshal(w.Body.Bytes(), &p)
		if !p.HasPin {
			t.Fatalf("expected has_pin true, got false")
		}
		pinProfileID = p.Id
	}

	// 9. Member tries select PIN profile without PIN verification -> 400
	{
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("POST", "/api/profiles/2/select", nil)
		req.Header.Set("Authorization", "Bearer "+memberToken)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 for selecting PIN-protected profile, got %d", w.Code)
		}
	}

	// 10. Member verifies with wrong PIN -> 401
	{
		vPayload := VerifyPINRequest{Pin: "9999"}
		b, _ := json.Marshal(vPayload)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("POST", "/api/profiles/2/verify-pin", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+memberToken)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 for wrong pin, got %d", w.Code)
		}
	}

	// 11. Member verifies with correct PIN -> 200
	{
		vPayload := VerifyPINRequest{Pin: "1234"}
		b, _ := json.Marshal(vPayload)
		w := httptest.NewRecorder()
		req, _ := http.NewRequest("POST", "/api/profiles/2/verify-pin", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+memberToken)
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("expected 200 for correct pin, got %d: %s", w.Code, w.Body.String())
		}
	}

	// 12. Config threshold update: member gets 403, admin succeeds
	{
		thresh := 85
		cfgPayload := UpdateServerConfigRequest{CompletionThresholdPercent: &thresh}
		b, _ := json.Marshal(cfgPayload)

		// Member attempt -> 403
		wMember := httptest.NewRecorder()
		reqMember, _ := http.NewRequest("PATCH", "/api/config", bytes.NewReader(b))
		reqMember.Header.Set("Content-Type", "application/json")
		reqMember.Header.Set("Authorization", "Bearer "+memberToken)
		router.ServeHTTP(wMember, reqMember)
		if wMember.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for member patching config, got %d", wMember.Code)
		}

		// Admin attempt -> 200
		wAdmin := httptest.NewRecorder()
		reqAdmin, _ := http.NewRequest("PATCH", "/api/config", bytes.NewReader(b))
		reqAdmin.Header.Set("Content-Type", "application/json")
		reqAdmin.Header.Set("Authorization", "Bearer "+adminToken)
		router.ServeHTTP(wAdmin, reqAdmin)
		if wAdmin.Code != http.StatusOK {
			t.Fatalf("expected 200 for admin patching config, got %d: %s", wAdmin.Code, wAdmin.Body.String())
		}
	}

	// 12. Admin cannot demote themselves to member role
	{
		// First get admin user id
		wMe := httptest.NewRecorder()
		reqMe, _ := http.NewRequest("GET", "/api/auth/me", nil)
		reqMe.Header.Set("Authorization", "Bearer "+adminToken)
		router.ServeHTTP(wMe, reqMe)
		var meRes AuthMeResponse
		_ = json.Unmarshal(wMe.Body.Bytes(), &meRes)

		// Attempt to demote self -> 400
		isAdm := false
		updatePayload := UpdateUserRequest{IsAdmin: &isAdm}
		b, _ := json.Marshal(updatePayload)
		wDemote := httptest.NewRecorder()
		reqDemote, _ := http.NewRequest("PATCH", fmt.Sprintf("/api/users/%d", meRes.User.Id), bytes.NewReader(b))
		reqDemote.Header.Set("Content-Type", "application/json")
		reqDemote.Header.Set("Authorization", "Bearer "+adminToken)
		router.ServeHTTP(wDemote, reqDemote)
		if wDemote.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 when admin tries to demote self, got %d: %s", wDemote.Code, wDemote.Body.String())
		}
	}

	// 13. Watch progress recording and retrieval (Continue Watching)
	{
		_ = database.SaveMovie(context.Background(), 100, map[string]interface{}{
			"title":        "Interstellar",
			"release_date": "2014-11-07",
			"images": map[string]interface{}{
				"poster_url":       "/images/100/poster.jpg",
				"poster_thumb_url": "/images/100/poster_thumb.jpg",
			},
		})

		// Post progress
		audioTrk := 2
		subTrk := 1
		progPayload := UpdateWatchProgressRequest{
			MovieId:         100,
			AudioTrackId:    &audioTrk,
			SubtitleTrackId: &subTrk,
			PositionSeconds: 120,
			DurationSeconds: 6000,
		}
		b, _ := json.Marshal(progPayload)
		wProg := httptest.NewRecorder()
		reqProg, _ := http.NewRequest("POST", "/api/user/progress", bytes.NewReader(b))
		reqProg.Header.Set("Content-Type", "application/json")
		reqProg.Header.Set("Authorization", "Bearer "+adminToken)
		router.ServeHTTP(wProg, reqProg)
		if wProg.Code != http.StatusOK {
			t.Fatalf("expected 200 when updating watch progress, got %d: %s", wProg.Code, wProg.Body.String())
		}

		// Get watch progress
		wGet := httptest.NewRecorder()
		reqGet, _ := http.NewRequest("GET", "/api/user/progress", nil)
		reqGet.Header.Set("Authorization", "Bearer "+adminToken)
		router.ServeHTTP(wGet, reqGet)
		if wGet.Code != http.StatusOK {
			t.Fatalf("expected 200 when getting watch progress, got %d: %s", wGet.Code, wGet.Body.String())
		}

		var items []WatchProgressItem
		if err := json.Unmarshal(wGet.Body.Bytes(), &items); err != nil {
			t.Fatalf("failed to unmarshal watch progress items: %v", err)
		}
		if len(items) != 1 {
			t.Fatalf("expected 1 watch progress item, got %d: %s", len(items), wGet.Body.String())
		}
		if items[0].MovieId != 100 || items[0].PositionSeconds != 120 || *items[0].Title != "Interstellar" {
			t.Fatalf("watch progress item data mismatch: %+v", items[0])
		}
		if items[0].AudioTrackId == nil || *items[0].AudioTrackId != 2 || items[0].SubtitleTrackId == nil || *items[0].SubtitleTrackId != 1 {
			t.Fatalf("expected audio track 2 and sub track 1, got %+v", items[0])
		}
		if items[0].PosterPath == nil || *items[0].PosterPath != "/images/100/poster_thumb.jpg" {
			t.Fatalf("expected poster path /images/100/poster_thumb.jpg, got %+v", items[0].PosterPath)
		}
	}

	_ = pinProfileID
}
