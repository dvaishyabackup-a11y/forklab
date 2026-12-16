package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/forklab/backend/internal/config"
	"github.com/forklab/backend/internal/httpapi"
	"github.com/forklab/backend/internal/importer"
	"github.com/forklab/backend/internal/store"
	"github.com/forklab/backend/migrations"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	cfg := config.Load()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	poolCfg, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		logger.Error("invalid DATABASE_URL", "error", err)
		os.Exit(1)
	}
	if os.Getenv("VERCEL") != "" {
		poolCfg.MaxConns = 5
	}
	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		logger.Error("failed to initialize postgres pool", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	// Automatically run idempotent schema + 36-ingredient seed on boot (zero-touch Neon setup).
	if cfg.AutoMigrate {
		migCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
		if err := migrations.RunAll(migCtx, pool); err != nil {
			logger.Error("auto-migration failed", "error", err)
			cancel()
			os.Exit(1)
		}
		cancel()
		logger.Info("database schema & seed verified")
	}

	var rdb *redis.Client
	if cfg.RedisURL != "" {
		opts, err := redis.ParseURL(cfg.RedisURL)
		if err != nil {
			logger.Error("invalid REDIS_URL", "error", err)
			os.Exit(1)
		}
		rdb = redis.NewClient(opts)
	} else if cfg.RedisAddr != "" {
		rdb = redis.NewClient(&redis.Options{Addr: cfg.RedisAddr})
	}
	if rdb != nil {
		defer rdb.Close()
	}

	repo := store.New(pool)
	worker := importer.NewWorker(rdb, repo, cfg.GeminiAPIKey, 2, cfg.InlineImportMode, logger)
	go worker.Start(ctx)

	var redisPing func(context.Context) error
	if rdb != nil {
		redisPing = func(c context.Context) error {
			return rdb.Ping(c).Err()
		}
	}

	apiServer := httpapi.NewServer(repo, worker, redisPing, httpapi.ServerOptions{
		GeminiAPIKey: cfg.GeminiAPIKey,
		JWTSecret:    cfg.JWTSecret,
		AuthRequired: cfg.AuthRequired,
		AIDailyLimit: cfg.AIDailyLimit,
	}, logger)

	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           apiServer,
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		logger.Info("ForkLab API listening",
			"port", cfg.Port,
			"env", cfg.Env,
			"inline_imports", cfg.InlineImportMode,
		)
		if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server error", "error", err)
			stop()
		}
	}()

	<-ctx.Done()
	logger.Info("shutting down ForkLab API gracefully")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpSrv.Shutdown(shutdownCtx); err != nil {
		logger.Error("graceful shutdown failed", "error", err)
	}
}
