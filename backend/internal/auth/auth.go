package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrInvalidToken = errors.New("invalid or expired token")
)

type ctxKey string

const userIDKey ctxKey = "auth_user_id"

// Claims holds standard HS256 JWT claims for a ForkLab user.
type Claims struct {
	Sub   string `json:"sub"`
	Email string `json:"email"`
	Exp   int64  `json:"exp"`
	Iat   int64  `json:"iat"`
}

// HashPassword hashes a plaintext password with bcrypt.
func HashPassword(plain string) (string, error) {
	if len(plain) < 6 {
		return "", fmt.Errorf("password must be at least 6 characters")
	}
	b, err := bcrypt.GenerateFromPassword([]byte(plain), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// CheckPassword verifies a plaintext password against a bcrypt hash.
func CheckPassword(hash, plain string) bool {
	if hash == "" || plain == "" {
		return false
	}
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(plain)) == nil
}

// SignToken creates an HS256 JWT valid for ttl.
func SignToken(userID uuid.UUID, email, secret string, ttl time.Duration) (string, error) {
	if secret == "" {
		return "", errors.New("jwt secret is empty")
	}
	headerJSON, _ := json.Marshal(map[string]string{"alg": "HS256", "typ": "JWT"})
	now := time.Now()
	claimsJSON, err := json.Marshal(Claims{
		Sub:   userID.String(),
		Email: email,
		Iat:   now.Unix(),
		Exp:   now.Add(ttl).Unix(),
	})
	if err != nil {
		return "", err
	}

	encHeader := base64.RawURLEncoding.EncodeToString(headerJSON)
	encClaims := base64.RawURLEncoding.EncodeToString(claimsJSON)
	signingInput := encHeader + "." + encClaims
	sig := computeHS256(signingInput, secret)
	return signingInput + "." + sig, nil
}

// ParseToken validates signature and expiry of an HS256 JWT and returns its Claims.
func ParseToken(token, secret string) (Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return Claims{}, ErrInvalidToken
	}

	signingInput := parts[0] + "." + parts[1]
	expectedSig := computeHS256(signingInput, secret)
	if !hmac.Equal([]byte(parts[2]), []byte(expectedSig)) {
		return Claims{}, ErrInvalidToken
	}

	rawClaims, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return Claims{}, ErrInvalidToken
	}

	var claims Claims
	if err := json.Unmarshal(rawClaims, &claims); err != nil {
		return Claims{}, ErrInvalidToken
	}
	if claims.Exp <= time.Now().Unix() {
		return Claims{}, ErrInvalidToken
	}
	if _, err := uuid.Parse(claims.Sub); err != nil {
		return Claims{}, ErrInvalidToken
	}
	return claims, nil
}

func computeHS256(input, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(input))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// Middleware authenticates Bearer JWT tokens.
// When required is false, unauthenticated requests fall back to defaultUserID for frictionless local dev.
func Middleware(secret string, required bool, defaultUserID uuid.UUID) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
			if strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
				rawToken := strings.TrimSpace(authHeader[7:])
				claims, err := ParseToken(rawToken, secret)
				if err != nil {
					w.Header().Set("Content-Type", "application/json")
					w.WriteHeader(http.StatusUnauthorized)
					_ = json.NewEncoder(w).Encode(map[string]string{"error": "invalid or expired token"})
					return
				}
				uid := uuid.MustParse(claims.Sub)
				ctx := context.WithValue(r.Context(), userIDKey, uid)
				next.ServeHTTP(w, r.WithContext(ctx))
				return
			}

			if required {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "authorization required"})
				return
			}

			ctx := context.WithValue(r.Context(), userIDKey, defaultUserID)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// UserIDFromContext extracts the authenticated user UUID from request context.
func UserIDFromContext(ctx context.Context, fallback uuid.UUID) uuid.UUID {
	if val, ok := ctx.Value(userIDKey).(uuid.UUID); ok && val != uuid.Nil {
		return val
	}
	return fallback
}
