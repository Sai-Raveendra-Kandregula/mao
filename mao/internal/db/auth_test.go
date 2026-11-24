package db

import (
	"context"
	"path/filepath"
	"testing"

	"mao/internal/auth"
)

func TestAuthAndProfiles(t *testing.T) {
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "test_auth.db")

	database, err := Open(dbPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer database.Close()

	ctx := context.Background()

	// 1. Initial setup check
	isSetup, err := database.IsServerSetup(ctx)
	if err != nil {
		t.Fatalf("IsServerSetup failed: %v", err)
	}
	if isSetup {
		t.Fatalf("Expected isSetup=false on empty db")
	}

	// 2. Initial Admin Setup
	passHash, _ := auth.HashPassword("supersecret")
	pinHash, _ := auth.HashPIN("1234")
	adminUser, adminProfile, err := database.CreateAdminSetup(ctx, "Home Mao", "admin", passHash, "Admin Profile", &pinHash)
	if err != nil {
		t.Fatalf("CreateAdminSetup failed: %v", err)
	}
	if adminUser.Username != "admin" || !adminUser.IsAdmin {
		t.Fatalf("Admin user invalid: %+v", adminUser)
	}
	if adminProfile.Name != "Admin Profile" || !adminProfile.HasPIN {
		t.Fatalf("Admin profile invalid: %+v", adminProfile)
	}

	// Double setup should fail
	if _, _, err := database.CreateAdminSetup(ctx, "Home Mao", "admin2", passHash, "P2", nil); err == nil {
		t.Fatalf("Expected double CreateAdminSetup to fail")
	}

	// 3. User operations
	guestHash, _ := auth.HashPassword("guestpass")
	guestUser, err := database.CreateUser(ctx, "guest", guestHash, false)
	if err != nil {
		t.Fatalf("CreateUser failed: %v", err)
	}
	if guestUser.IsAdmin {
		t.Fatalf("Guest user should not be admin")
	}

	users, err := database.ListUsers(ctx)
	if err != nil {
		t.Fatalf("ListUsers failed: %v", err)
	}
	if len(users) != 2 {
		t.Fatalf("Expected 2 users, got %d", len(users))
	}

	// Deleting the last admin should fail
	if err := database.DeleteUser(ctx, adminUser.ID); err != ErrCannotDeleteLastAdmin {
		t.Fatalf("Expected ErrCannotDeleteLastAdmin, got: %v", err)
	}

	// 4. Profile operations
	kidsProfile, err := database.CreateProfile(ctx, "Kids", "#10b981", "baby", false, nil)
	if err != nil {
		t.Fatalf("CreateProfile failed: %v", err)
	}
	if kidsProfile.HasPIN {
		t.Fatalf("Kids profile should not have PIN")
	}

	profiles, err := database.ListProfiles(ctx)
	if err != nil {
		t.Fatalf("ListProfiles failed: %v", err)
	}
	if len(profiles) != 2 {
		t.Fatalf("Expected 2 profiles, got %d", len(profiles))
	}

	// Verify PIN
	fetchedAdmin, err := database.GetProfileByID(ctx, adminProfile.ID)
	if err != nil {
		t.Fatalf("GetProfileByID failed: %v", err)
	}
	if fetchedAdmin.PINHash == nil || !auth.CheckPIN(*fetchedAdmin.PINHash, "1234") {
		t.Fatalf("PIN check failed")
	}
	if auth.CheckPIN(*fetchedAdmin.PINHash, "9999") {
		t.Fatalf("Wrong PIN should not match")
	}

	// 5. Config threshold
	threshold := database.GetCompletionThreshold(ctx)
	if threshold != 90 {
		t.Fatalf("Expected default threshold 90, got %d", threshold)
	}
	if err := database.SetConfig(ctx, "completion_threshold_percent", "85"); err != nil {
		t.Fatalf("SetConfig failed: %v", err)
	}
	if database.GetCompletionThreshold(ctx) != 85 {
		t.Fatalf("Expected updated threshold 85")
	}

	// 6. Watch progress
	_ = database.SaveMovie(ctx, 100, map[string]interface{}{"title": "Inception"})
	audioID := 2
	subID := 1
	if err := database.SaveWatchProgress(ctx, adminProfile.ID, 100, nil, &audioID, &subID, 3600, 7200, false); err != nil {
		t.Fatalf("SaveWatchProgress failed: %v", err)
	}
	wp, err := database.GetWatchProgress(ctx, adminProfile.ID, 100)
	if err != nil {
		t.Fatalf("GetWatchProgress failed: %v", err)
	}
	if wp.PositionSeconds != 3600 || wp.Completed || wp.AudioTrackID == nil || *wp.AudioTrackID != 2 || wp.SubtitleTrackID == nil || *wp.SubtitleTrackID != 1 {
		t.Fatalf("WatchProgress mismatch: %+v", wp)
	}

	wpList, err := database.ListProfileWatchProgress(ctx, adminProfile.ID, 10)
	if err != nil {
		t.Fatalf("ListProfileWatchProgress failed: %v", err)
	}
	if len(wpList) != 1 {
		t.Fatalf("Expected 1 watch progress item, got %d", len(wpList))
	}
}
