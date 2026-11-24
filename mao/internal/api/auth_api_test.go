package api

import (
	"bytes"
	"encoding/json"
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

	_ = pinProfileID
}
