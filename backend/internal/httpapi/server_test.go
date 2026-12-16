package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/forklab/backend/internal/domain"
	"github.com/forklab/backend/internal/store"
	"github.com/google/uuid"
)

type fakeRepo struct {
	ingredients map[uuid.UUID]domain.Ingredient
	versions    map[uuid.UUID]domain.RecipeVersion
	mealLogs    []domain.DailyMealLog
}

func (f *fakeRepo) Ping(context.Context) error { return nil }

func (f *fakeRepo) SearchIngredients(context.Context, string, int) ([]domain.Ingredient, error) {
	out := make([]domain.Ingredient, 0, len(f.ingredients))
	for _, ing := range f.ingredients {
		out = append(out, ing)
	}
	return out, nil
}

func (f *fakeRepo) CreateIngredient(_ context.Context, ing domain.Ingredient) (domain.Ingredient, error) {
	ing.ID = uuid.New()
	f.ingredients[ing.ID] = ing
	return ing, nil
}

func (f *fakeRepo) ResolveVersionIngredients(_ context.Context, inputs []store.IngredientInput) ([]domain.VersionIngredient, error) {
	res := make([]domain.VersionIngredient, 0, len(inputs))
	for i, in := range inputs {
		var ingPtr *domain.Ingredient
		if in.IngredientID != nil {
			if found, ok := f.ingredients[*in.IngredientID]; ok {
				cp := found
				ingPtr = &cp
			}
		}
		g, conf, err := domain.ResolveGrams(in.Quantity, in.Unit, ingPtr)
		if err != nil {
			return nil, err
		}
		res = append(res, domain.VersionIngredient{
			IngredientID:  in.IngredientID,
			DisplayName:   in.DisplayName,
			Quantity:      in.Quantity,
			Unit:          domain.NormalizeUnit(in.Unit),
			ResolvedGrams: g,
			Confidence:    conf,
			SortOrder:     i + 1,
			Ingredient:    ingPtr,
		})
	}
	return res, nil
}

func (f *fakeRepo) CreateDishWithInitialVersion(context.Context, store.CreateDishInput) (domain.Dish, domain.RecipeVersion, error) {
	return domain.Dish{}, domain.RecipeVersion{}, nil
}

func (f *fakeRepo) ListDishSummaries(context.Context, uuid.UUID, string, bool, float64) ([]domain.DishSummary, error) {
	return []domain.DishSummary{}, nil
}

func (f *fakeRepo) GetDishDetail(context.Context, uuid.UUID) (domain.Dish, []domain.RecipeVersion, error) {
	return domain.Dish{}, nil, store.ErrNotFound
}

func (f *fakeRepo) CreateBranch(context.Context, uuid.UUID, string, *uuid.UUID) (domain.Branch, error) {
	return domain.Branch{}, nil
}

func (f *fakeRepo) CreateVersion(context.Context, store.CreateVersionInput) (domain.RecipeVersion, error) {
	return domain.RecipeVersion{}, nil
}

func (f *fakeRepo) GetVersionWithIngredients(_ context.Context, id uuid.UUID) (domain.RecipeVersion, error) {
	v, ok := f.versions[id]
	if !ok {
		return domain.RecipeVersion{}, store.ErrNotFound
	}
	return v, nil
}

func (f *fakeRepo) CreateCookLog(_ context.Context, in store.CreateCookLogInput) (domain.CookLog, error) {
	return domain.CookLog{ID: uuid.New(), VersionID: in.VersionID, Rating: in.Rating, Notes: in.Notes}, nil
}

func (f *fakeRepo) ListCookLogs(context.Context, uuid.UUID) ([]domain.CookLog, error) {
	return []domain.CookLog{}, nil
}

func (f *fakeRepo) GetUserTargets(context.Context, uuid.UUID) (domain.UserTargets, error) {
	return domain.UserTargets{DailyKcal: 2100, ProteinG: 145, CarbsG: 220, FatG: 65}, nil
}

func (f *fakeRepo) UpdateUserTargets(_ context.Context, _ uuid.UUID, t domain.UserTargets) (domain.UserTargets, error) {
	return t, nil
}

func (f *fakeRepo) LogDailyMeal(_ context.Context, in store.LogMealInput) (domain.DailyMealLog, error) {
	m := domain.DailyMealLog{ID: uuid.New(), Label: in.Label, Servings: in.Servings, SnapshotMacros: in.Macros}
	f.mealLogs = append(f.mealLogs, m)
	return m, nil
}

func (f *fakeRepo) DeleteDailyMealLog(context.Context, uuid.UUID, uuid.UUID) error { return nil }

func (f *fakeRepo) GetDailySummary(_ context.Context, _ uuid.UUID, date string) (domain.DailySummary, error) {
	return domain.DailySummary{
		Date:      date,
		Targets:   domain.UserTargets{DailyKcal: 2100, ProteinG: 145, CarbsG: 220, FatG: 65},
		Remaining: domain.Macros{Kcal: 1200, ProteinG: 90},
		Meals:     f.mealLogs,
	}, nil
}

func (f *fakeRepo) CreateImportJob(_ context.Context, userID uuid.UUID, url, caption string) (domain.ImportJob, error) {
	return domain.ImportJob{ID: uuid.New(), UserID: userID, SourceURL: url, RawCaption: caption, Status: "queued"}, nil
}

func (f *fakeRepo) GetImportJob(context.Context, uuid.UUID) (domain.ImportJob, error) {
	return domain.ImportJob{}, store.ErrNotFound
}

func (f *fakeRepo) ListImportJobs(context.Context, uuid.UUID, int) ([]domain.ImportJob, error) {
	return []domain.ImportJob{}, nil
}

func TestHealthAndPreviewEndpoints(t *testing.T) {
	eggID := uuid.New()
	repo := &fakeRepo{
		ingredients: map[uuid.UUID]domain.Ingredient{
			eggID: {
				ID:            eggID,
				Name:          "Whole Egg",
				KcalPer100g:   143,
				ProteinPer100: 12.6,
				CarbsPer100:   0.7,
				FatPer100:     9.5,
				PricePerKgINR: 150,
				UnitGrams:     map[string]float64{"piece": 50},
			},
		},
		versions: map[uuid.UUID]domain.RecipeVersion{},
	}

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(repo, nil, func(context.Context) error { return nil }, "", logger)

	// 1. Health check
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /healthz = %d, want 200", rec.Code)
	}

	// 2. Live recipe preview
	body, _ := json.Marshal(previewRecipeRequest{
		Servings: 2,
		Ingredients: []store.IngredientInput{
			{IngredientID: &eggID, DisplayName: "Whole Egg", Quantity: 4, Unit: "pieces"},
		},
	})
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/v1/recipes/preview", bytes.NewReader(body))
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/recipes/preview = %d, want 200: %s", rec.Code, rec.Body.String())
	}

	var resp struct {
		Summary domain.RecipeSummary `json:"summary"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if resp.Summary.PerServingMacros.Kcal != 143 || resp.Summary.PerServingMacros.ProteinG != 12.6 {
		t.Errorf("unexpected per-serving macros: %+v", resp.Summary.PerServingMacros)
	}

	// 3. Quick-add daily meal log
	mealBody, _ := json.Marshal(store.LogMealInput{
		Label:    "2 Boiled Eggs",
		MealSlot: "breakfast",
		Servings: 1,
		Macros:   domain.Macros{Kcal: 143, ProteinG: 12.6, FatG: 9.5},
	})
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/v1/daily-logs", bytes.NewReader(mealBody))
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /api/v1/daily-logs = %d, want 201: %s", rec.Code, rec.Body.String())
	}

	// 4. Queue Reel import job
	impBody, _ := json.Marshal(importReelRequest{
		SourceURL: "https://instagram.com/reel/test",
		Caption:   "200g paneer",
	})
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodPost, "/api/v1/imports/reel", bytes.NewReader(impBody))
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusAccepted {
		t.Fatalf("POST /api/v1/imports/reel = %d, want 202: %s", rec.Code, rec.Body.String())
	}
}
