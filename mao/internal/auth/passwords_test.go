package auth

import (
	"testing"
)

func TestPasswordHashingAndVerification(t *testing.T) {
	hash, err := HashPassword("s3cr3t-password")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	if hash == "" || hash == "s3cr3t-password" {
		t.Fatalf("expected hashed password, got %q", hash)
	}
	if !CheckPassword(hash, "s3cr3t-password") {
		t.Fatalf("expected CheckPassword to match valid password")
	}
	if CheckPassword(hash, "wrong-password") {
		t.Fatalf("expected CheckPassword to reject invalid password")
	}
}

func TestPINHashingAndVerification(t *testing.T) {
	hash, err := HashPIN("1234")
	if err != nil {
		t.Fatalf("HashPIN failed: %v", err)
	}
	if !CheckPIN(hash, "1234") {
		t.Fatalf("expected CheckPIN to match valid PIN")
	}
	if CheckPIN(hash, "9999") {
		t.Fatalf("expected CheckPIN to reject invalid PIN")
	}
}

func TestGenerateToken(t *testing.T) {
	tok1, err := GenerateToken()
	if err != nil {
		t.Fatalf("GenerateToken failed: %v", err)
	}
	tok2, err := GenerateToken()
	if err != nil {
		t.Fatalf("GenerateToken failed: %v", err)
	}
	if len(tok1) != 64 {
		t.Fatalf("expected 64-char hex token, got %d (%q)", len(tok1), tok1)
	}
	if tok1 == tok2 {
		t.Fatalf("expected unique tokens, got duplicate %q", tok1)
	}
}
