package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"mao/internal/db"
)

func TestAuthMiddlewareHelpers(t *testing.T) {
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
	adminTok := "admin-tok-1"
	if err := database.CreateSession(ctx, adminTok, user.ID, &prof.ID, "dev", "web", "127.0.0.1", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	member, err := database.CreateUser(ctx, "member", "secret123", false)
	if err != nil {
		t.Fatal(err)
	}
	memberTok := "member-tok-1"
	if err := database.CreateSession(ctx, memberTok, member.ID, nil, "dev", "web", "127.0.0.1", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	s := &Server{db: database}

	// RequireUser: missing token -> 401
	r := gin.New()
	r.GET("/user", s.RequireUser(), func(c *gin.Context) { c.Status(http.StatusOK) })
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/user", nil))
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}

	// RequireUser: invalid token -> 401
	w = httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/user", nil)
	req.Header.Set("Authorization", "Bearer invalid-tok")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}

	// RequireUser + RequireAdmin + RequireProfile
	r2 := gin.New()
	r2.GET("/admin", s.RequireUser(), s.RequireAdmin(), func(c *gin.Context) { c.Status(http.StatusOK) })
	r2.GET("/profile", s.RequireUser(), s.RequireProfile(), func(c *gin.Context) { c.Status(http.StatusOK) })

	// member fails RequireAdmin -> 403
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/admin", nil)
	req.Header.Set("Authorization", "Bearer "+memberTok)
	r2.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin, got %d", w.Code)
	}

	// member without profile fails RequireProfile -> 403
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/profile", nil)
	req.Header.Set("Authorization", "Bearer "+memberTok)
	r2.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 without profile, got %d", w.Code)
	}

	// admin passes RequireAdmin and RequireProfile -> 200
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/admin", nil)
	req.Header.Set("Authorization", "Bearer "+adminTok)
	r2.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin, got %d", w.Code)
	}

	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/profile", nil)
	req.Header.Set("Authorization", "Bearer "+adminTok)
	r2.ServeHTTP(w, req)
	if w.Code != http.StatusOK || user.ID == 0 || prof.ID == 0 {
		t.Fatalf("expected 200 for profile, got %d", w.Code)
	}
}
