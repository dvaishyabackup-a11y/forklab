package config

import (
	"os"
	"strings"
)

// Config holds runtime configuration loaded from environment variables.
type Config struct {
	Port             string
	Env              string
	DatabaseURL      string
	RedisURL         string // Full redis:// or rediss:// (Upstash TLS) URL; takes precedence over RedisAddr
	RedisAddr        string // Local host:port fallback
	GeminiAPIKey     string
	AutoMigrate      bool // Run embedded SQL schema + seed on boot (great for Neon + Cloud Run)
	InlineImportMode bool // Process Reel imports inside request lifecycle (safe for scale-to-zero Cloud Run)
}

// Load reads environment variables with local development defaults.
func Load() Config {
	// Detect Cloud Run automatically via K_SERVICE if INLINE_IMPORT_MODE isn't explicitly set.
	isCloudRun := os.Getenv("K_SERVICE") != ""
	defaultRedisAddr := "localhost:6379"
	if isCloudRun {
		defaultRedisAddr = ""
	}
	return Config{
		Port:             getEnv("PORT", "8080"),
		Env:              getEnv("ENV", "development"),
		DatabaseURL:      getEnv("DATABASE_URL", "postgres://forklab:forklab_dev@localhost:5432/forklab?sslmode=disable"),
		RedisURL:         os.Getenv("REDIS_URL"),
		RedisAddr:        getEnv("REDIS_ADDR", defaultRedisAddr),
		GeminiAPIKey:     os.Getenv("GEMINI_API_KEY"),
		AutoMigrate:      getBoolEnv("AUTO_MIGRATE", true),
		InlineImportMode: getBoolEnv("INLINE_IMPORT_MODE", isCloudRun),
	}
}

func getEnv(key, fallback string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return fallback
}

func getBoolEnv(key string, fallback bool) bool {
	val := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	if val == "" {
		return fallback
	}
	return val == "1" || val == "true" || val == "yes"
}
