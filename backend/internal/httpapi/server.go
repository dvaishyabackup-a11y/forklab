package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/forklab/backend/internal/advisor"
	"github.com/forklab/backend/internal/domain"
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
}

// JobEnqueuer enqueues async Reel extraction jobs into Redis.
type JobEnqueuer interface {
	Enqueue(ctx context.Context, jobID, userID uuid.UUID, sourceURL, caption string) error
}

type Server struct {
	repo         Repository
	enqueuer     JobEnqueuer
	redisPing    func(ctx context.Context) error
	geminiAPIKey string
	logger       *slog.Logger
	router       chi.Router
}

func NewServer(repo Repository, enqueuer JobEnqueuer, redisPing func(ctx context.Context) error, geminiAPIKey string, logger *slog.Logger) *Server {
	s := &Server{
		repo:         repo,
		enqueuer:     enqueuer,
		redisPing:    redisPing,
		geminiAPIKey: geminiAPIKey,
		logger:       logger,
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
		r.Get("/ingredients", s.handleSearchIngredients)
		r.Post("/ingredients", s.handleCreateIngredient)

		// Live dry-run macro & cost preview while editing a recipe
		r.Post("/recipes/preview", s.handlePreviewRecipe)

		// Dishes, Branches, Immutable Versions & Git-Style Diff
		r.Get("/dishes", s.handleListDishes)
		r.Post("/dishes", s.handleCreateDish)
		r.Get("/dishes/{dishID}", s.handleGetDish)
		r.Post("/dishes/{dishID}/branches", s.handleCreateBranch)
		r.Post("/dishes/{dishID}/versions", s.handleCreateVersion)
		r.Get("/dishes/{dishID}/diff", s.handleDiffVersions)

		r.Get("/versions/{versionID}", s.handleGetVersion)
		r.Get("/versions/{versionID}/cook-logs", s.handleListCookLogs)
		r.Post("/versions/{versionID}/cook-logs", s.handleCreateCookLog)
		r.Post("/versions/{versionID}/suggest-tweaks", s.handleSuggestTweaks)

		// Whole-day macro tracking & targets
		r.Get("/user/targets", s.handleGetUserTargets)
		r.Put("/user/targets", s.handleUpdateUserTargets)
		r.Get("/daily-logs", s.handleGetDailySummary)
		r.Post("/daily-logs", s.handleLogDailyMeal)
		r.Delete("/daily-logs/{logID}", s.handleDeleteDailyMeal)

		// Async Instagram Reel / URL Importer
		r.Get("/imports", s.handleListImports)
		r.Post("/imports/reel", s.handleImportReel)
		r.Get("/imports/{jobID}", s.handleGetImportJob)
	})

	return r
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
	status := r.URL.Query().Get("status")
	fitsRemaining := r.URL.Query().Get("fits_remaining") == "true"

	var remainingKcal float64
	if fitsRemaining {
		today := time.Now().Format("2006-01-02")
		summary, err := s.repo.GetDailySummary(r.Context(), store.DefaultDevUserID, today)
		if err == nil {
			remainingKcal = summary.Remaining.Kcal
		}
	}

	dishes, err := s.repo.ListDishSummaries(r.Context(), store.DefaultDevUserID, status, fitsRemaining, remainingKcal)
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

func (s *Server) handleGetDish(w http.ResponseWriter, r *http.Request) {
	dishID, err := uuid.Parse(chi.URLParam(r, "dishID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid dishID"})
		return
	}

	dish, versions, err := s.repo.GetDishDetail(r.Context(), dishID)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "dish not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load dish", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"dish":     dish,
		"versions": versions,
	})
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

func (s *Server) handleSuggestTweaks(w http.ResponseWriter, r *http.Request) {
	versionID, err := uuid.Parse(chi.URLParam(r, "versionID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid versionID"})
		return
	}

	var req suggestTweaksRequest
	_ = json.NewDecoder(r.Body).Decode(&req)

	ver, err := s.repo.GetVersionWithIngredients(r.Context(), versionID)
	if errors.Is(err, store.ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "version not found"})
		return
	}
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load version", err)
		return
	}

	library, err := s.repo.SearchIngredients(r.Context(), "", 100)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to load ingredient library", err)
		return
	}

	proposal := advisor.SuggestHealthierTweaks(r.Context(), ver, library, req.Goal, s.geminiAPIKey)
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
	req.UserID = store.DefaultDevUserID

	created, err := s.repo.CreateCookLog(r.Context(), req)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to create cook log", err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleGetUserTargets(w http.ResponseWriter, r *http.Request) {
	targets, err := s.repo.GetUserTargets(r.Context(), store.DefaultDevUserID)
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
	updated, err := s.repo.UpdateUserTargets(r.Context(), store.DefaultDevUserID, req)
	if err != nil {
		s.writeError(w, http.StatusInternalServerError, "failed to update user targets", err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleGetDailySummary(w http.ResponseWriter, r *http.Request) {
	date := r.URL.Query().Get("date")
	summary, err := s.repo.GetDailySummary(r.Context(), store.DefaultDevUserID, date)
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
	req.UserID = store.DefaultDevUserID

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
	err = s.repo.DeleteDailyMealLog(r.Context(), store.DefaultDevUserID, logID)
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

	job, err := s.repo.CreateImportJob(r.Context(), store.DefaultDevUserID, strings.TrimSpace(req.SourceURL), strings.TrimSpace(req.Caption))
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

func (s *Server) handleGetImportJob(w http.ResponseWriter, r *http.Request) {
	jobID, err := uuid.Parse(chi.URLParam(r, "jobID"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid jobID"})
		return
	}
	job, err := s.repo.GetImportJob(r.Context(), jobID)
	if errors.Is(err, store.ErrNotFound) {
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
	jobs, err := s.repo.ListImportJobs(r.Context(), store.DefaultDevUserID, 15)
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
