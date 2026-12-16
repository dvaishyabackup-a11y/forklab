package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var ErrEmailExists = errors.New("email already registered")

// UserAccount represents an authenticated user record.
type UserAccount struct {
	ID           uuid.UUID `json:"id"`
	Email        string    `json:"email"`
	DisplayName  string    `json:"display_name"`
	PasswordHash string    `json:"-"`
	CreatedAt    time.Time `json:"created_at"`
}

// AIQuotaStatus summarizes a user's daily server-side AI allowance.
type AIQuotaStatus struct {
	Used      int `json:"used"`
	Limit     int `json:"limit"`
	Remaining int `json:"remaining"`
}

// CreateUser registers a new ForkLab user account.
func (s *Store) CreateUser(ctx context.Context, email, displayName, passwordHash string) (UserAccount, error) {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	cleanName := strings.TrimSpace(displayName)
	if cleanName == "" {
		cleanName = strings.Split(cleanEmail, "@")[0]
	}

	var u UserAccount
	err := s.pool.QueryRow(ctx, `
		INSERT INTO users (email, display_name, password_hash)
		VALUES ($1, $2, $3)
		RETURNING id, email, display_name, password_hash, created_at
	`, cleanEmail, cleanName, passwordHash).Scan(&u.ID, &u.Email, &u.DisplayName, &u.PasswordHash, &u.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return UserAccount{}, ErrEmailExists
		}
		return UserAccount{}, fmt.Errorf("create user: %w", err)
	}
	return u, nil
}

// GetUserByEmail fetches a user account by email for login verification.
func (s *Store) GetUserByEmail(ctx context.Context, email string) (UserAccount, error) {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	var u UserAccount
	err := s.pool.QueryRow(ctx, `
		SELECT id, email, display_name, password_hash, created_at
		FROM users
		WHERE email = $1
	`, cleanEmail).Scan(&u.ID, &u.Email, &u.DisplayName, &u.PasswordHash, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return UserAccount{}, ErrNotFound
	}
	if err != nil {
		return UserAccount{}, fmt.Errorf("get user by email: %w", err)
	}
	return u, nil
}

// GetUserByID fetches a user profile by UUID.
func (s *Store) GetUserByID(ctx context.Context, userID uuid.UUID) (UserAccount, error) {
	var u UserAccount
	err := s.pool.QueryRow(ctx, `
		SELECT id, email, display_name, password_hash, created_at
		FROM users
		WHERE id = $1
	`, userID).Scan(&u.ID, &u.Email, &u.DisplayName, &u.PasswordHash, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return UserAccount{}, ErrNotFound
	}
	if err != nil {
		return UserAccount{}, fmt.Errorf("get user by id: %w", err)
	}
	return u, nil
}

// CheckAndConsumeAIQuota atomically increments a user's daily AI counter if under dailyLimit.
// Uses a single conditional UPSERT in PostgreSQL so it is concurrency-safe without needing Redis.
func (s *Store) CheckAndConsumeAIQuota(ctx context.Context, userID uuid.UUID, dailyLimit int) (AIQuotaStatus, bool, error) {
	if dailyLimit <= 0 {
		dailyLimit = 15
	}
	today := time.Now().UTC().Format("2006-01-02")

	var used int
	err := s.pool.QueryRow(ctx, `
		INSERT INTO ai_usage_daily (user_id, usage_date, request_count, updated_at)
		VALUES ($1, $2::date, 1, NOW())
		ON CONFLICT (user_id, usage_date) DO UPDATE
		SET request_count = ai_usage_daily.request_count + 1,
		    updated_at    = NOW()
		WHERE ai_usage_daily.request_count < $3
		RETURNING request_count
	`, userID, today, dailyLimit).Scan(&used)
	if errors.Is(err, pgx.ErrNoRows) {
		// Limit already reached
		return AIQuotaStatus{Used: dailyLimit, Limit: dailyLimit, Remaining: 0}, false, nil
	}
	if err != nil {
		return AIQuotaStatus{}, false, fmt.Errorf("consume ai quota: %w", err)
	}

	rem := dailyLimit - used
	if rem < 0 {
		rem = 0
	}
	return AIQuotaStatus{Used: used, Limit: dailyLimit, Remaining: rem}, true, nil
}

// GetAIQuotaStatus reads a user's current daily AI usage without incrementing it.
func (s *Store) GetAIQuotaStatus(ctx context.Context, userID uuid.UUID, dailyLimit int) (AIQuotaStatus, error) {
	if dailyLimit <= 0 {
		dailyLimit = 15
	}
	today := time.Now().UTC().Format("2006-01-02")
	var used int
	err := s.pool.QueryRow(ctx, `
		SELECT request_count FROM ai_usage_daily
		WHERE user_id = $1 AND usage_date = $2::date
	`, userID, today).Scan(&used)
	if errors.Is(err, pgx.ErrNoRows) {
		used = 0
	} else if err != nil {
		return AIQuotaStatus{}, fmt.Errorf("get ai quota: %w", err)
	}
	rem := dailyLimit - used
	if rem < 0 {
		rem = 0
	}
	return AIQuotaStatus{Used: used, Limit: dailyLimit, Remaining: rem}, nil
}
