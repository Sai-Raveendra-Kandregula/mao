package db

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func TestOpenConfiguresPragmasAndUserVersion(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "test.db")
	d, err := Open(dbPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer d.Close()

	var busyTimeout int
	if err := d.conn.QueryRow(`PRAGMA busy_timeout`).Scan(&busyTimeout); err != nil {
		t.Fatalf("busy_timeout query failed: %v", err)
	}
	if busyTimeout < 5000 {
		t.Fatalf("expected busy_timeout >= 5000, got %d", busyTimeout)
	}

	var fk int
	if err := d.conn.QueryRow(`PRAGMA foreign_keys`).Scan(&fk); err != nil {
		t.Fatalf("foreign_keys query failed: %v", err)
	}
	if fk != 1 {
		t.Fatalf("expected foreign_keys = 1, got %d", fk)
	}

	var userVersion int
	if err := d.conn.QueryRow(`PRAGMA user_version`).Scan(&userVersion); err != nil {
		t.Fatalf("user_version query failed: %v", err)
	}
	if userVersion < 3 {
		t.Fatalf("expected user_version >= 3, got %d", userVersion)
	}
}

func TestDeleteExpiredSessions(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "sessions.db")
	d, err := Open(dbPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer d.Close()

	ctx := context.Background()
	u, err := d.CreateUser(ctx, "alice", "hash", true)
	if err != nil {
		t.Fatalf("CreateUser failed: %v", err)
	}

	if err := d.CreateSession(ctx, "s1", u.ID, nil, "expired-tok", "test", "127.0.0.1", time.Now().Add(-time.Hour)); err != nil {
		t.Fatalf("CreateSession expired failed: %v", err)
	}
	if err := d.CreateSession(ctx, "s2", u.ID, nil, "active-tok", "test", "127.0.0.1", time.Now().Add(time.Hour)); err != nil {
		t.Fatalf("CreateSession active failed: %v", err)
	}

	deleted, err := d.DeleteExpiredSessions(ctx)
	if err != nil {
		t.Fatalf("DeleteExpiredSessions failed: %v", err)
	}
	if deleted != 1 {
		t.Fatalf("expected 1 deleted session, got %d", deleted)
	}

	if s, _, _, err := d.GetSession(ctx, "s2"); err != nil || s == nil {
		t.Fatalf("expected s2 to remain, got s=%v err=%v", s, err)
	}
	if s, _, _, err := d.GetSession(ctx, "s1"); err == nil && s != nil {
		t.Fatalf("expected s1 to be deleted")
	}
}
