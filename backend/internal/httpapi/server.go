package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/forklab/backend/internal/advisor"
	"github.com/forklab/backend/internal/auth"
	"github.com/forklab/backend/internal/domain"
	"github.com/forklab/backend/internal/gemini"
	"github.com/forklab/backend/internal/importer"
	"github.com/forklab/backend/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/google/uuid"
)

// Repository defines all data operations required by the HTTP layer.
type Repository interface {
	Ping(ctx context.Context) error
	SearchIngredients(ctx context.Context, query string, limit int) ([]domain.Ingredient, error)
	CreateIngredient(ctx context.Context, ing domain.Ingredient) (domain.Ingredient, error)
	ResolveVersionIngredients(ctx context.Context, inputs []store.IngredientInput) ([]domain.VersionIngredient, error)
	CreateDishWithInitialVersion(ctx context.Context, input store.CreateDishInput) (domain.Dish, domain.RecipeVersion, error)
	ListDishSummaries(ctx context.Context, userID uuid.UUID, status string, fitsRemaining bool, maxKcal float64) ([]domain.DishSummary, error)
	GetDishDetail(ctx context.Context, dishID uuid.UUID) (domain.Dish, []domain.RecipeVersion, error)
	DeleteDish(ctx context.Context, userID, dishID uuid.UUID) error
	CreateBranch(ctx context.Context, dishID uuid.UUID, name string, fromVersionID *uuid.UUID) (domain.Branch, error)
	CreateVersion(ctx context.Context, input store.CreateVersionInput) (domain.RecipeVersion, error)
	GetVersionWithIngredients(ctx context.Context, versionID uuid.UUID) (domain.RecipeVersion, error)

	// Post-cook tasting logs
	CreateCookLog(ctx context.Context, input store.CreateCookLogInput) (domain.CookLog, error)
	ListCookLogs(ctx context.Context, versionID uuid.UUID) ([]domain.CookLog, error)

	// Whole-day macro tracking & targets
	GetUserTargets(ctx context.Context, userID uuid.UUID) (domain.UserTargets, error)
	UpdateUserTargets(ctx context.Context, userID uuid.UUID, t domain.UserTargets) (domain.UserTargets, error)
	LogDailyMeal(ctx context.Context, input store.LogMealInput) (domain.DailyMealLog, error)
	DeleteDailyMealLog(ctx context.Context, userID, logID uuid.UUID) error
	GetDailySummary(ctx context.Context, userID uuid.UUID, date string) (domain.DailySummary, error)

	// Async Reel imports
	CreateImportJob(ctx context.Context, userID uuid.UUID, sourceURL, rawCaption string) (domain.ImportJob, error)
	GetImportJob(ctx context.Context, jobID uuid.UUID) (domain.ImportJob, error)
	ListImportJobs(ctx context.Context, userID uuid.UUID, limit int) ([]domain.ImportJob, error)

	// Friends Beta Auth & AI Rate Limiting
	CreateUser(ctx context.Context, email, displayName, passwordHash string) (store.UserAccount, error)
	GetUserByEmail(ctx context.Context, email string) (store.UserAccount, error)
	GetUserByID(ctx context.Context, userID uuid.UUID) (store.UserAccount, error)
	CheckAndConsumeAIQuota(ctx context.Context, userID uuid.UUID, dailyLimit int) (store.AIQuotaStatus, bool, error)
	GetAIQuotaStatus(ctx context.Context, userID uuid.UUID, dailyLimit int) (store.AIQuotaStatus, error)

	// Persistent Postgres AI Response Cache
	GetCachedFoodEstimate(ctx context.Context, normalizedQuery string) (store.CachedFoodEstimate, bool, error)
	SaveCachedFoodEstimate(ctx context.Context, normalizedQuery string, est store.CachedFoodEstimate) error
	GetCachedTweakProposal(ctx context.Context, versionID uuid.UUID, goal string) ([]byte, bool, error)
	SaveCachedTweakProposal(ctx context.Context, versionID uuid.UUID, goal string, proposalJSON []byte) error
}

// JobEnqueuer enqueues async Reel extraction jobs into Redis.
type JobEnqueuer interface {
	Enqueue(ctx context.Context, jobID, userID uuid.UUID, sourceURL, caption string) error
}

// ServerOptions configures auth, AI proxy, and rate limiting on the HTTP server.
type ServerOptions struct {
	GeminiAPIKey string
	JWTSecret    string
	AuthRequired bool
	AIDailyLimit int
}

type Server struct {
	repo      Repository
	enqueuer  JobEnqueuer
	redisPing func(ctx context.Context) error
	opts      ServerOptions
	logger    *slog.Logger
	router    chi.Router
}

func NewServer(repo Repository, enqueuer JobEnqueuer, redisPing func(ctx context.Context) error, opts ServerOptions, logger *slog.Logger) *Server {
	if opts.JWTSecret == "" {
		opts.JWTSecret = "forklab-dev-jwt-secret"
	}
	if opts.AIDailyLimit <= 0 {
		opts.AIDailyLimit = 15
	}
	s := &Server{
		repo:      repo,
		enqueuer:  enqueuer,
		redisPing: redisPing,
		opts:      opts,
		logger:    logger,
	}
	s.router = s.routes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.router.ServeHTTP(w, r)
}

func (s *Server) routes() chi.Router {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Recoverer)
	r.Use(corsMiddleware)

	r.Get("/healthz", s.handleHealth)

	r.Route("/api/v1", func(r chi.Router) {
		// Public auth routes
		r.Post("/auth/register", s.handleRegister)
		r.Post("/auth/login", s.handleLogin)

		// Protected routes (JWT required in production; falls back to dev chef in local dev)
		r.Group(func(r chi.Router) {
			r.Use(auth.Middleware(s.opts.JWTSecret, s.opts.AuthRequired, store.DefaultDevUserID))

			r.Get("/auth/me", s.handleMe)

			r.Get("/ingredients", s.handleSearchIngredients)
			r.Post("/ingredients", s.handleCreateIngredient)
			r.Post("/foods/estimate", s.handleEstimateFood)
			r.Post("/recipes/preview", s.handlePreviewRecipe)

			r.Get("/dishes", s.handleListDishes)
			r.Post("/dishes", s.handleCreateDish)
			r.Get("/dishes/{dishID}", s.handleGetDish)
			r.Delete("/dishes/{dishID}", s.handleDeleteDish)
			r.Post("/dishes/{dishID}/branches", s.handleCreateBranch)
			r.Post("/dishes/{dishID}/versions", s.handleCreateVersion)
			r.Get("/dishes/{dishID}/diff", s.handleDiffVersions)

			r.Get("/versions/{versionID}", s.handleGetVersion)
			r.Get("/versions/{versionID}/cook-logs", s.handleListCookLogs)
			r.Post("/versions/{versionID}/cook-logs", s.handleCreateCookLog)
			r.Post("/versions/{versionID}/suggest-tweaks", s.handleSuggestTweaks)

			r.Get("/user/targets", s.handleGetUserTargets)
			r.Put("/user/targets", s.handleUpdateUserTargets)
			r.Get("/daily-logs", s.handleGetDailySummary)
			r.Post("/daily-logs", s.handleLogDailyMeal)
			r.Delete("/daily-logs/{logID}", s.handleDeleteDailyMeal)

			r.Get("/imports", s.handleListImports)
			r.Post("/imports/reel", s.handleImportReel)
			r.Post("/imports/image", s.handleImportMedia("image"))
			r.Post("/imports/audio", s.handleImportMedia("audio"))
			r.Get("/imports/{jobID}", s.handleGetImportJob)
		})
	})

	return r
}

func currentUserID(r *http.Request) uuid.UUID {
	return auth.UserIDFromContext(r.Context(), store.DefaultDevUserID)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	dbStatus := "ok"
	if err := s.repo.Ping(r.Context()); err != nil {
		dbStatus = "error: " + err.Error()
	}

	redisStatus := "ok"
	if s.redisPing != nil {
		if err := s.redisPing(r.Context()); err != nil {
			redisStatus = "error: " + err.Error()
		}
	}

	code := http.StatusOK
	if dbStatus != "ok" || redisStatus != "ok" {
		code = http.StatusServiceUnavailable
	}

	writeJSON(w, code, map[string]any{
		"status": map[string]string{
			"postgres": dbStatus,
			"redis":    redisStatus,
		},
	})
}

type registerRequest struct {
	Email       string `json:"email"`
	Password    string `json:"password"`
	DisplayName string `json:"display_name"`
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if !strings.Contains(email, "@") || len(email) < 5 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "valid email is required"})
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	user, err := s.repo.CreateUser(r.Context(), email, req.DisplayName, hash)
	if errors.Is(err, store.ErrEmailExists) {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "an account with this email already exists"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to create user", err)
		return
	}

	token, err := auth.SignToken(user.ID, user.Email, s.opts.JWTSecret, 30*24*time.Hour)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to issue token", err)
		return
	}

	writeJSON(w, http.StatusCreated, map[string]any{
		"token": token,
		"user":  user,
	})
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	user, err := s.repo.GetUserByEmail(r.Context(), req.Email)
	if errors.Is(err, store.ErrNotFound) || !auth.CheckPassword(user.PasswordHash, req.Password) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid email or password"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to login", err)
		return
	}

	token, err := auth.SignToken(user.ID, user.Email, s.opts.JWTSecret, 30*24*time.Hour)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to issue token", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token": token,
		"user":  user,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	uid := currentUserID(r)
	type userRes struct {
		user store.UserAccount
		err  error
	}
	uCh := make(chan userRes, 1)
	qCh := make(chan store.AIQuotaStatus, 1)

	go func() {
		u, err := s.repo.GetUserByID(r.Context(), uid)
		uCh <- userRes{user: u, err: err}
	}()
	go func() {
		q, _ := s.repo.GetAIQuotaStatus(r.Context(), uid, s.opts.AIDailyLimit)
		qCh <- q
	}()

	ur := <-uCh
	quota := <-qCh

	if errors.Is(ur.err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "user not found"})
		return
	}
	if ur.err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load user", ur.err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":     ur.user,
		"ai_quota": quota,
	})
}

type estimateFoodRequest struct {
	Query string `json:"query"`
}

type estimatedFoodResponse struct {
	Label       string        `json:"label"`
	ServingNote string        `json:"serving_note"`
	Macros      domain.Macros `json:"macros"`
}

func (s *Server) handleEstimateFood(w http.ResponseWriter, r *http.Request) {
	var req estimateFoodRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	query := strings.TrimSpace(req.Query)
	if len(query) < 2 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Enter a food name to estimate."})
		return
	}

	normQuery := store.NormalizeFoodQuery(query)
	if cached, hit, err := s.repo.GetCachedFoodEstimate(r.Context(), normQuery); err == nil && hit {
		w.Header().Set("X-Cache", "HIT")
		writeJSON(w, http.StatusOK, estimatedFoodResponse{
			Label:       cached.Label,
			ServingNote: cached.ServingNote,
			Macros:      cached.Macros,
		})
		return
	}

	if strings.TrimSpace(s.opts.GeminiAPIKey) == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "Smart food lookup is unavailable right now."})
		return
	}

	prompt := fmt.Sprintf(`You are a precision Indian & global nutritionist (IFCT 2017 & USDA FoodData Central).
Estimate realistic nutrition for the exact food and portion described by the user: "%s"
If no portion is given, assume 1 standard serving (e.g., 1 medium fruit, 1 katori/bowl, 1 plate, or 1 cup).
Return ONLY valid JSON with this exact schema:
{
  "label": "Clean concise food name with portion (e.g. 2 Aloo Parathas with Curd)",
  "serving_note": "Approximate gram weight or serving description (e.g. ~260g total)",
  "macros": {
    "kcal": 480,
    "protein_g": 12.5,
    "carbs_g": 64.0,
    "fat_g": 18.5,
    "fiber_g": 6.0
  }
}`, query)

	raw, err := gemini.GenerateJSON(r.Context(), s.opts.GeminiAPIKey, []gemini.Part{{"text": prompt}}, 15*time.Second)
	if err != nil {
		s.logger.Warn("food estimate failed", "query", query, "error", err)
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{
			"error": "Our nutrition estimator is busy right now — please try again in a few seconds.",
		})
		return
	}

	var parsed estimatedFoodResponse
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil || parsed.Macros.Kcal <= 0 {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]string{
			"error": "Could not estimate that food — try being a bit more specific (e.g. '1 bowl rajma chawal').",
		})
		return
	}
	if strings.TrimSpace(parsed.Label) == "" {
		parsed.Label = query
	}

	if err := s.repo.SaveCachedFoodEstimate(r.Context(), normQuery, store.CachedFoodEstimate{
		Label:       parsed.Label,
		ServingNote: parsed.ServingNote,
		Macros:      parsed.Macros,
	}); err != nil {
		s.logger.Warn("failed to cache food estimate", "query", normQuery, "error", err)
	}

	w.Header().Set("X-Cache", "MISS")
	writeJSON(w, http.StatusOK, parsed)
}

func (s *Server) handleSearchIngredients(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))

	items, err := s.repo.SearchIngredients(r.Context(), q, limit)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to search ingredients", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ingredients": items})
}

func (s *Server) handleCreateIngredient(w http.ResponseWriter, r *http.Request) {
	var ing domain.Ingredient
	if err := json.NewDecoder(r.Body).Decode(&ing); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if ing.Name == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "name is required"})
		return
	}

	created, err := s.repo.CreateIngredient(r.Context(), ing)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to create ingredient", err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

type previewRecipeRequest struct {
	Servings    float64                 `json:"servings"`
	Ingredients []store.IngredientInput `json:"ingredients"`
}

func (s *Server) handlePreviewRecipe(w http.ResponseWriter, r *http.Request) {
	var req previewRecipeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.Servings <= 0 {
		req.Servings = 1
	}

	resolved, err := s.repo.ResolveVersionIngredients(r.Context(), req.Ingredients)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	summary, err := domain.CalculateRecipeSummary(resolved, req.Servings)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"summary":     summary,
		"ingredients": resolved,
	})
}

func (s *Server) handleListDishes(w http.ResponseWriter, r *http.Request) {
	uid := currentUserID(r)
	status := r.URL.Query().Get("status")
	fitsRemaining := r.URL.Query().Get("fits_remaining") == "true"

	var remainingKcal float64
	if fitsRemaining {
		today := time.Now().Format("2006-01-02")
		summary, err := s.repo.GetDailySummary(r.Context(), uid, today)
		if err == nil {
			remainingKcal = summary.Remaining.Kcal
		}
	}

	dishes, err := s.repo.ListDishSummaries(r.Context(), uid, status, fitsRemaining, remainingKcal)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to list dishes", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"dishes":         dishes,
		"fits_remaining": fitsRemaining,
		"remaining_kcal": remainingKcal,
	})
}

func (s *Server) handleCreateDish(w http.ResponseWriter, r *http.Request) {
	var req store.CreateDishInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.Title == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "title is required"})
		return
	}
	req.UserID = currentUserID(r)

	dish, ver, err := s.repo.CreateDishWithInitialVersion(r.Context(), req)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to create dish", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"dish":            dish,
		"initial_version": ver,
	})
}

func (s *Server) handleDeleteDish(w http.ResponseWriter, r *http.Request) {
	dishID, err := uuid.Parse(chi.URLParam(r, "dishID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid dish id"})
		return
	}
	if err := s.repo.DeleteDish(r.Context(), currentUserID(r), dishID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "dish not found"})
			return
		}
		s.writeError(w, http.StatusInternalServerError, "failed to delete dish", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleGetDish(w http.ResponseWriter, r *http.Request) {
	dishID, err := uuid.Parse(chi.URLParam(r, "dishID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid dishID"})
		return
	}

	dish, versions, err := s.repo.GetDishDetail(r.Context(), dishID)
	if errors.Is(err, store.ErrNotFound) || dish.UserID != currentUserID(r) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "dish not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load dish", err)
		return
	}

	// Find default head version so Dish Detail renders in a single round-trip.
	var headID uuid.UUID
	for _, b := range dish.Branches {
		if dish.DefaultBranchID != nil && b.ID == *dish.DefaultBranchID && b.HeadVersionID != nil {
			headID = *b.HeadVersionID
			break
		}
	}
	if headID == uuid.Nil && len(dish.Branches) > 0 && dish.Branches[0].HeadVersionID != nil {
		headID = *dish.Branches[0].HeadVersionID
	}
	if headID == uuid.Nil && len(versions) > 0 {
		headID = versions[0].ID
	}

	resp := map[string]any{
		"dish":     dish,
		"versions": versions,
	}
	if headID != uuid.Nil {
		type verResult struct {
			ver domain.RecipeVersion
			err error
		}
		type logResult struct {
			logs []domain.CookLog
			err  error
		}
		verCh := make(chan verResult, 1)
		logCh := make(chan logResult, 1)
		go func() {
			v, e := s.repo.GetVersionWithIngredients(r.Context(), headID)
			verCh <- verResult{ver: v, err: e}
		}()
		go func() {
			l, e := s.repo.ListCookLogs(r.Context(), headID)
			logCh <- logResult{logs: l, err: e}
		}()
		vr := <-verCh
		lr := <-logCh
		if vr.err == nil {
			resp["active_version"] = vr.ver
		}
		if lr.err == nil {
			resp["cook_logs"] = lr.logs
		} else {
			resp["cook_logs"] = []domain.CookLog{}
		}
	}

	writeJSON(w, http.StatusOK, resp)
}

type createBranchRequest struct {
	Name          string     `json:"name"`
	FromVersionID *uuid.UUID `json:"from_version_id,omitempty"`
}

func (s *Server) handleCreateBranch(w http.ResponseWriter, r *http.Request) {
	dishID, err := uuid.Parse(chi.URLParam(r, "dishID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid dishID"})
		return
	}
	dish, _, err := s.repo.GetDishDetail(r.Context(), dishID)
	if errors.Is(err, store.ErrNotFound) || dish.UserID != currentUserID(r) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "dish not found"})
		return
	}

	var req createBranchRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.Name == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "branch name is required"})
		return
	}

	branch, err := s.repo.CreateBranch(r.Context(), dishID, req.Name, req.FromVersionID)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to create branch", err)
		return
	}
	writeJSON(w, http.StatusCreated, branch)
}

func (s *Server) handleCreateVersion(w http.ResponseWriter, r *http.Request) {
	dishID, err := uuid.Parse(chi.URLParam(r, "dishID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid dishID"})
		return
	}
	dish, _, err := s.repo.GetDishDetail(r.Context(), dishID)
	if errors.Is(err, store.ErrNotFound) || dish.UserID != currentUserID(r) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "dish not found"})
		return
	}

	var req store.CreateVersionInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.BranchID == uuid.Nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "branch_id is required"})
		return
	}
	req.DishID = dishID

	ver, err := s.repo.CreateVersion(r.Context(), req)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "branch not found for dish"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to create version", err)
		return
	}
	writeJSON(w, http.StatusCreated, ver)
}

func (s *Server) handleGetVersion(w http.ResponseWriter, r *http.Request) {
	versionID, err := uuid.Parse(chi.URLParam(r, "versionID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid versionID"})
		return
	}

	ver, err := s.repo.GetVersionWithIngredients(r.Context(), versionID)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "version not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load version", err)
		return
	}

	if rawServings := r.URL.Query().Get("servings"); rawServings != "" {
		target, err := strconv.ParseFloat(rawServings, 64)
		if err != nil || target <= 0 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "servings must be a positive number"})
			return
		}
		scaled, err := domain.ScaleIngredients(ver.Ingredients, ver.Servings, target)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		ratio := target / ver.Servings
		ver.Ingredients = scaled
		ver.Servings = target
		ver.TotalMacros = domain.Macros{
			Kcal:     ver.PerServing.Kcal * target,
			ProteinG: ver.PerServing.ProteinG * target,
			CarbsG:   ver.PerServing.CarbsG * target,
			FatG:     ver.PerServing.FatG * target,
			FiberG:   ver.PerServing.FiberG * target,
		}
		ver.TotalCostINR = ver.TotalCostINR * ratio
	}

	writeJSON(w, http.StatusOK, ver)
}

func (s *Server) handleDiffVersions(w http.ResponseWriter, r *http.Request) {
	fromID, err := uuid.Parse(r.URL.Query().Get("from"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "valid 'from' version UUID is required"})
		return
	}
	toID, err := uuid.Parse(r.URL.Query().Get("to"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "valid 'to' version UUID is required"})
		return
	}

	fromVer, err := s.repo.GetVersionWithIngredients(r.Context(), fromID)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "'from' version not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load 'from' version", err)
		return
	}

	toVer, err := s.repo.GetVersionWithIngredients(r.Context(), toID)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "'to' version not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load 'to' version", err)
		return
	}

	diff := domain.DiffVersions(fromVer, toVer)
	writeJSON(w, http.StatusOK, diff)
}

type suggestTweaksRequest struct {
	Goal string `json:"goal"` // balanced | higher_protein | lower_calorie
}

func normalizeTweakGoal(goal string) string {
	switch strings.ToLower(strings.TrimSpace(goal)) {
	case advisor.GoalHigherProtein, "protein", "high_protein":
		return advisor.GoalHigherProtein
	case advisor.GoalLowerCalorie, "calories", "low_calorie", "weight_loss":
		return advisor.GoalLowerCalorie
	default:
		return advisor.GoalBalanced
	}
}

func (s *Server) handleSuggestTweaks(w http.ResponseWriter, r *http.Request) {
	versionID, err := uuid.Parse(chi.URLParam(r, "versionID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid versionID"})
		return
	}

	var req suggestTweaksRequest
	_ = json.NewDecoder(r.Body).Decode(&req)
	normGoal := normalizeTweakGoal(req.Goal)

	// Immutable recipe_versions never mutate, so a cached (version_id, goal) proposal is always exact.
	if cachedRaw, hit, err := s.repo.GetCachedTweakProposal(r.Context(), versionID, normGoal); err == nil && hit && len(cachedRaw) > 0 {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Cache", "HIT")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(cachedRaw)
		return
	}

	type verRes struct {
		ver domain.RecipeVersion
		err error
	}
	type libRes struct {
		lib []domain.Ingredient
		err error
	}
	vCh := make(chan verRes, 1)
	lCh := make(chan libRes, 1)
	go func() {
		v, e := s.repo.GetVersionWithIngredients(r.Context(), versionID)
		vCh <- verRes{ver: v, err: e}
	}()
	go func() {
		l, e := s.repo.SearchIngredients(r.Context(), "", 100)
		lCh <- libRes{lib: l, err: e}
	}()
	vr := <-vCh
	lr := <-lCh

	if errors.Is(vr.err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "version not found"})
		return
	}
	if vr.err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load version", vr.err)
		return
	}
	if lr.err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load ingredient library", lr.err)
		return
	}

	proposal := advisor.SuggestHealthierTweaks(r.Context(), vr.ver, lr.lib, normGoal, s.opts.GeminiAPIKey)
	if proposal.Source == "gemini" {
		if encoded, mErr := json.Marshal(proposal); mErr == nil {
			if cErr := s.repo.SaveCachedTweakProposal(r.Context(), versionID, normGoal, encoded); cErr != nil {
				s.logger.Warn("failed to cache tweak proposal", "version_id", versionID, "goal", normGoal, "error", cErr)
			}
		}
	}

	w.Header().Set("X-Cache", "MISS")
	writeJSON(w, http.StatusOK, proposal)
}

func (s *Server) handleListCookLogs(w http.ResponseWriter, r *http.Request) {
	versionID, err := uuid.Parse(chi.URLParam(r, "versionID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid versionID"})
		return
	}
	logs, err := s.repo.ListCookLogs(r.Context(), versionID)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to list cook logs", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"cook_logs": logs})
}

func (s *Server) handleCreateCookLog(w http.ResponseWriter, r *http.Request) {
	versionID, err := uuid.Parse(chi.URLParam(r, "versionID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid versionID"})
		return
	}
	var req store.CreateCookLogInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.Rating < 0 || req.Rating > 10 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "rating must be between 0 and 10"})
		return
	}
	req.VersionID = versionID
	req.UserID = currentUserID(r)

	created, err := s.repo.CreateCookLog(r.Context(), req)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to create cook log", err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleGetUserTargets(w http.ResponseWriter, r *http.Request) {
	targets, err := s.repo.GetUserTargets(r.Context(), currentUserID(r))
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to get user targets", err)
		return
	}
	writeJSON(w, http.StatusOK, targets)
}

func (s *Server) handleUpdateUserTargets(w http.ResponseWriter, r *http.Request) {
	var req domain.UserTargets
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.DailyKcal <= 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "daily_kcal_target must be positive"})
		return
	}
	updated, err := s.repo.UpdateUserTargets(r.Context(), currentUserID(r), req)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to update user targets", err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleGetDailySummary(w http.ResponseWriter, r *http.Request) {
	date := r.URL.Query().Get("date")
	summary, err := s.repo.GetDailySummary(r.Context(), currentUserID(r), date)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load daily summary", err)
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

func (s *Server) handleLogDailyMeal(w http.ResponseWriter, r *http.Request) {
	var req store.LogMealInput
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.VersionID == nil && strings.TrimSpace(req.Label) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "either version_id or label is required"})
		return
	}
	req.UserID = currentUserID(r)

	entry, err := s.repo.LogDailyMeal(r.Context(), req)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "recipe version not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to log meal", err)
		return
	}
	writeJSON(w, http.StatusCreated, entry)
}

func (s *Server) handleDeleteDailyMeal(w http.ResponseWriter, r *http.Request) {
	logID, err := uuid.Parse(chi.URLParam(r, "logID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid logID"})
		return
	}
	err = s.repo.DeleteDailyMealLog(r.Context(), currentUserID(r), logID)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "meal log not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to delete meal log", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type importReelRequest struct {
	SourceURL string `json:"source_url"`
	Caption   string `json:"caption"`
}

func (s *Server) handleImportReel(w http.ResponseWriter, r *http.Request) {
	var req importReelRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if strings.TrimSpace(req.SourceURL) == "" && strings.TrimSpace(req.Caption) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "source_url or caption text is required"})
		return
	}

	job, err := s.repo.CreateImportJob(r.Context(), currentUserID(r), strings.TrimSpace(req.SourceURL), strings.TrimSpace(req.Caption))
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to create import job", err)
		return
	}

	if s.enqueuer != nil {
		if err := s.enqueuer.Enqueue(r.Context(), job.ID, job.UserID, job.SourceURL, job.RawCaption); err != nil {
			s.writeError(w, http.StatusInternalServerError, "failed to enqueue import job", err)
			return
		}
	}

	writeJSON(w, http.StatusAccepted, job)
}

type importMediaRequest struct {
	Base64Data string `json:"base64_data"`
	MimeType   string `json:"mime_type"`
	TitleHint  string `json:"title_hint"`
}

func (s *Server) handleImportMedia(mediaKind string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if strings.TrimSpace(s.opts.GeminiAPIKey) == "" {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{
				"error": "server GEMINI_API_KEY is not configured yet",
			})
			return
		}

		var req importMediaRequest
		// Cap payload size at 12 MB for mobile photos/audio clips
		r.Body = http.MaxBytesReader(w, r.Body, 12<<20)
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid or oversized media JSON body"})
			return
		}
		if strings.TrimSpace(req.Base64Data) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "base64_data is required"})
			return
		}

		uid := currentUserID(r)
		quota, err := s.repo.GetAIQuotaStatus(r.Context(), uid, s.opts.AIDailyLimit)
		if err != nil {
			s.writeError(w, http.StatusInternalServerError, "failed to check AI quota", err)
			return
		}
		if quota.Remaining <= 0 {
			writeJSON(w, http.StatusTooManyRequests, map[string]any{
				"error":    fmt.Sprintf("Daily AI limit reached (%d/%d). Resets tomorrow!", quota.Used, quota.Limit),
				"ai_quota": quota,
			})
			return
		}

		library, err := s.repo.SearchIngredients(r.Context(), "", 100)
		if err != nil {
			s.writeError(w, http.StatusInternalServerError, "failed to load ingredient library", err)
			return
		}
		libNames := make([]string, 0, len(library))
		for _, ing := range library {
			libNames = append(libNames, ing.Name)
		}

		extracted, err := importer.ExtractRecipeFromMedia(
			r.Context(), mediaKind, req.Base64Data, req.MimeType, req.TitleHint, libNames, s.opts.GeminiAPIKey,
		)
		if err != nil {
			s.logger.Error("media recipe extraction failed", "kind", mediaKind, "error", err)
			msg := err.Error()
			lower := strings.ToLower(msg)
			switch {
			case strings.Contains(lower, "busy") || strings.Contains(lower, "503") || strings.Contains(lower, "high demand") || strings.Contains(lower, "timeout"):
				writeJSON(w, http.StatusServiceUnavailable, map[string]string{
					"error": "Our AI chef is busy right now — please tap Extract again in a few seconds.",
				})
			case strings.Contains(lower, "not configured") || strings.Contains(lower, "api key"):
				writeJSON(w, http.StatusServiceUnavailable, map[string]string{
					"error": "AI scanning is temporarily unavailable — please try again shortly.",
				})
			case strings.Contains(lower, "{") || strings.Contains(lower, "status "):
				if mediaKind == "audio" {
					writeJSON(w, http.StatusUnprocessableEntity, map[string]string{
						"error": "Could not hear ingredients clearly — try speaking a bit closer to the mic.",
					})
				} else {
					writeJSON(w, http.StatusUnprocessableEntity, map[string]string{
						"error": "Could not read a recipe from that photo — try a clearer or closer screenshot.",
					})
				}
			default:
				writeJSON(w, http.StatusUnprocessableEntity, map[string]string{"error": msg})
			}
			return
		}

		if updatedQuota, _, qErr := s.repo.CheckAndConsumeAIQuota(r.Context(), uid, s.opts.AIDailyLimit); qErr == nil {
			quota = updatedQuota
		}

		ingInputs := make([]store.IngredientInput, 0, len(extracted.Ingredients))
		for _, ext := range extracted.Ingredients {
			var matchedID *uuid.UUID
			displayName := ext.Name
			if candidates, sErr := s.repo.SearchIngredients(r.Context(), ext.Name, 1); sErr == nil && len(candidates) > 0 {
				cid := candidates[0].ID
				matchedID = &cid
				displayName = candidates[0].Name
			}
			ingInputs = append(ingInputs, store.IngredientInput{
				IngredientID: matchedID,
				DisplayName:  displayName,
				RawText:      ext.RawText,
				Quantity:     ext.Quantity,
				Unit:         ext.Unit,
			})
		}

		tag := "photo-scan"
		commitMsg := "Scanned from photo / screenshot"
		if mediaKind == "audio" {
			tag = "voice-note"
			commitMsg = "Dictated via voice recording"
		}

		dish, ver, err := s.repo.CreateDishWithInitialVersion(r.Context(), store.CreateDishInput{
			UserID:        uid,
			Title:         extracted.Title,
			Description:   extracted.Description,
			Status:        "to_try",
			Tags:          []string{tag},
			Servings:      extracted.Servings,
			CommitMessage: commitMsg,
			Steps:         extracted.Steps,
			Ingredients:   ingInputs,
		})
		if err != nil {
			s.writeError(w, http.StatusInternalServerError, "failed to save extracted dish", err)
			return
		}

		writeJSON(w, http.StatusCreated, map[string]any{
			"dish":            dish,
			"initial_version": ver,
			"ai_quota":        quota,
		})
	}
}

func (s *Server) handleGetImportJob(w http.ResponseWriter, r *http.Request) {
	jobID, err := uuid.Parse(chi.URLParam(r, "jobID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid jobID"})
		return
	}
	job, err := s.repo.GetImportJob(r.Context(), jobID)
	if errors.Is(err, store.ErrNotFound) || job.UserID != currentUserID(r) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "import job not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load import job", err)
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (s *Server) handleListImports(w http.ResponseWriter, r *http.Request) {
	jobs, err := s.repo.ListImportJobs(r.Context(), currentUserID(r), 15)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to list import jobs", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
}

func (s *Server) writeError(w http.ResponseWriter, status int, msg string, err error) {
	s.logger.Error(msg, "error", err)
	writeJSON(w, status, map[string]string{"error": msg})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}
