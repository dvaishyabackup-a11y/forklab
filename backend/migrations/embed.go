package migrations

import (
	"context"
	"embed"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed 001_init.sql 002_seed_ingredients.sql 003_auth_and_limits.sql 004_seed_direct_foods.sql 005_ai_response_cache.sql
var sqlFiles embed.FS

// RunAll executes idempotent schema creation and seed SQL on startup
// so fresh cloud databases (e.g. Neon / Supabase) bootstrap with zero manual psql steps.
// On already-initialized databases, a single lightweight check short-circuits in ~2ms
// so serverless cold starts stay fast.
func RunAll(ctx context.Context, pool *pgxpool.Pool) error {
	var alreadyBootstrapped bool
	err := pool.QueryRow(ctx, `
		SELECT to_regclass('public.ai_usage_daily') IS NOT NULL
		   AND to_regclass('public.food_estimates_cache') IS NOT NULL
		   AND to_regclass('public.tweak_proposals_cache') IS NOT NULL
		   AND to_regclass('public.ingredients') IS NOT NULL
		   AND EXISTS (SELECT 1 FROM ingredients WHERE name = 'Banana' LIMIT 1)
	`).Scan(&alreadyBootstrapped)
	if err == nil && alreadyBootstrapped {
		return nil
	}

	for _, filename := range []string{
		"001_init.sql",
		"002_seed_ingredients.sql",
		"003_auth_and_limits.sql",
		"004_seed_direct_foods.sql",
		"005_ai_response_cache.sql",
	} {
		sqlBytes, err := sqlFiles.ReadFile(filename)
		if err != nil {
			return fmt.Errorf("read embedded migration %s: %w", filename, err)
		}
		if _, err := pool.Exec(ctx, string(sqlBytes)); err != nil {
			return fmt.Errorf("exec migration %s: %w", filename, err)
		}
	}
	return nil
}
