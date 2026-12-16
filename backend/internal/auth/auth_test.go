package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestPasswordAndJWTRoundTrip(t *testing.T) {
	hash, err := HashPassword("s3cretPass!")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	if !CheckPassword(hash, "s3cretPass!") {
		t.Fatal("CheckPassword rejected valid password")
	}
	if CheckPassword(hash, "wrongPass") {
		t.Fatal("CheckPassword accepted wrong password")
	}

	uid := uuid.New()
	secret := "test-secret-key"
	tok, err := SignToken(uid, "chef@example.com", secret, time.Hour)
	if err != nil {
		t.Fatalf("SignToken failed: %v", err)
	}

	claims, err := ParseToken(tok, secret)
	if err != nil {
		t.Fatalf("ParseToken failed: %v", err)
	}
	if claims.Sub != uid.String() || claims.Email != "chef@example.com" {
		t.Errorf("unexpected claims: %+v", claims)
	}

	if _, err := ParseToken(tok, "wrong-secret"); err == nil {
		t.Fatal("ParseToken accepted token signed with wrong secret")
	}
}

func TestMiddlewareRequiredVsOptional(t *testing.T) {
	secret := "mid-secret"
	defaultID := uuid.New()
	realID := uuid.New()
	tok, _ := SignToken(realID, "friend@example.com", secret, time.Hour)

	var seenID uuid.UUID
	inner := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenID = UserIDFromContext(r.Context(), uuid.Nil)
		w.WriteHeader(http.StatusOK)
	})

	// Required mode rejects missing header
	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	rec := httptest.NewRecorder()
	Middleware(secret, true, defaultID)(inner).ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when auth required, got %d", rec.Code)
	}

	// Required mode accepts valid Bearer token and injects userID
	req = httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("Authorization", "Bearer "+tok)
	rec = httptest.NewRecorder()
	Middleware(secret, true, defaultID)(inner).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || seenID != realID {
		t.Fatalf("expected 200 with userID %s, got code=%d id=%s", realID, rec.Code, seenID)
	}

	// Optional mode falls back to defaultID
	req = httptest.NewRequest(http.MethodGet, "/test", nil)
	rec = httptest.NewRecorder()
	Middleware(secret, false, defaultID)(inner).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || seenID != defaultID {
		t.Fatalf("expected fallback defaultID %s, got code=%d id=%s", defaultID, rec.Code, seenID)
	}
}
