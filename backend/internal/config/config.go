package config

import (
	"os"
	"strconv"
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
	JWTSecret        string
	AuthRequired     bool // Enforces Bearer JWT on /api/v1/* (default true in production, false in dev)
	AIDailyLimit     int  // Max server-side Gemini calls per user per day
	AutoMigrate      bool // Run embedded SQL schema + seed on boot (great for Neon + Cloud Run)
	InlineImportMode bool // Process Reel imports inside request lifecycle (safe for scale-to-zero Cloud Run)
}

// Load reads environment variables with local development defaults.
func Load() Config {
	env := getEnv("ENV", "development")
	isServerless := os.Getenv("K_SERVICE") != "" || os.Getenv("VERCEL") != ""
	defaultRedisAddr := "localhost:6379"
	if isServerless {
		defaultRedisAddr = ""
	}
	aiLimit := getIntEnv("AI_DAILY_LIMIT", 200)
	if aiLimit < 200 {
		aiLimit = 200
	}
	return Config{
		Port:             getEnv("PORT", "8080"),
		Env:              env,
		DatabaseURL:      getEnv("DATABASE_URL", "postgres://forklab:forklab_dev@localhost:5432/forklab?sslmode=disable"),
		RedisURL:         os.Getenv("REDIS_URL"),
		RedisAddr:        getEnv("REDIS_ADDR", defaultRedisAddr),
		GeminiAPIKey:     os.Getenv("GEMINI_API_KEY"),
		JWTSecret:        getEnv("JWT_SECRET", "forklab-dev-jwt-secret-change-in-prod"),
		AuthRequired:     getBoolEnv("AUTH_REQUIRED", env == "production"),
		AIDailyLimit:     aiLimit,
		AutoMigrate:      getBoolEnv("AUTO_MIGRATE", true),
		InlineImportMode: getBoolEnv("INLINE_IMPORT_MODE", isServerless),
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

func getIntEnv(key string, fallback int) int {
	val := strings.TrimSpace(os.Getenv(key))
	if val == "" {
		return fallback
	}
	n, err := strconv.Atoi(val)
	if err != nil || n <= 0 {
		return fallback
	}
	return n
}
