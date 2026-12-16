package migrations

import (
	"context"
	"embed"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed 001_init.sql 002_seed_ingredients.sql 003_auth_and_limits.sql
var sqlFiles embed.FS

// RunAll executes idempotent schema creation and seed SQL on startup
// so fresh cloud databases (e.g. Neon / Supabase) bootstrap with zero manual psql steps.
func RunAll(ctx context.Context, pool *pgxpool.Pool) error {
	for _, filename := range []string{"001_init.sql", "002_seed_ingredients.sql", "003_auth_and_limits.sql"} {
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
