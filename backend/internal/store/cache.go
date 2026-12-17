package store

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/forklab/backend/internal/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// CachedFoodEstimate stores a reusable AI nutrition estimate keyed by normalized query.
type CachedFoodEstimate struct {
	Label       string        `json:"label"`
	ServingNote string        `json:"serving_note"`
	Macros      domain.Macros `json:"macros"`
}

// NormalizeFoodQuery collapses casing and whitespace so minor typing variations hit the same cache row.
func NormalizeFoodQuery(q string) string {
	return strings.ToLower(strings.Join(strings.Fields(strings.TrimSpace(q)), " "))
}

// GetCachedFoodEstimate looks up a previously estimated food query and increments its hit counter.
func (s *Store) GetCachedFoodEstimate(ctx context.Context, normalizedQuery string) (CachedFoodEstimate, bool, error) {
	if normalizedQuery == "" {
		return CachedFoodEstimate{}, false, nil
	}
	var out CachedFoodEstimate
	var rawMacros []byte
	err := s.pool.QueryRow(ctx, `
		UPDATE food_estimates_cache
		SET hit_count  = hit_count + 1,
		    updated_at = NOW()
		WHERE normalized_query = $1
		RETURNING label, serving_note, macros
	`, normalizedQuery).Scan(&out.Label, &out.ServingNote, &rawMacros)
	if errors.Is(err, pgx.ErrNoRows) {
		return CachedFoodEstimate{}, false, nil
	}
	if err != nil {
		return CachedFoodEstimate{}, false, err
	}
	if err := json.Unmarshal(rawMacros, &out.Macros); err != nil {
		return CachedFoodEstimate{}, false, err
	}
	return out, true, nil
}

// SaveCachedFoodEstimate upserts a verified AI food estimate into Postgres for future instant reuse.
func (s *Store) SaveCachedFoodEstimate(ctx context.Context, normalizedQuery string, est CachedFoodEstimate) error {
	if normalizedQuery == "" {
		return nil
	}
	rawMacros, err := json.Marshal(est.Macros)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO food_estimates_cache (normalized_query, label, serving_note, macros)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (normalized_query) DO UPDATE
		SET label        = EXCLUDED.label,
		    serving_note = EXCLUDED.serving_note,
		    macros       = EXCLUDED.macros,
		    updated_at   = NOW()
	`, normalizedQuery, est.Label, est.ServingNote, rawMacros)
	return err
}

// GetCachedTweakProposal retrieves a cached AI Healthier Swaps JSON payload for an immutable (version_id, goal).
func (s *Store) GetCachedTweakProposal(ctx context.Context, versionID uuid.UUID, goal string) ([]byte, bool, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx, `
		SELECT proposal
		FROM tweak_proposals_cache
		WHERE version_id = $1 AND goal = $2
	`, versionID, goal).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	return raw, true, nil
}

// SaveCachedTweakProposal persists a verified AI Healthier Swaps JSON payload for an immutable recipe version.
func (s *Store) SaveCachedTweakProposal(ctx context.Context, versionID uuid.UUID, goal string, proposalJSON []byte) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO tweak_proposals_cache (version_id, goal, proposal)
		VALUES ($1, $2, $3)
		ON CONFLICT (version_id, goal) DO UPDATE
		SET proposal   = EXCLUDED.proposal,
		    created_at = NOW()
	`, versionID, goal, proposalJSON)
	return err
}
