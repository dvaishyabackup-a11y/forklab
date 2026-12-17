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
	users       map[string]store.UserAccount
	usersByID   map[uuid.UUID]store.UserAccount
	aiUsed      map[uuid.UUID]int
	mealLogs    []domain.DailyMealLog
	foodCache   map[string]store.CachedFoodEstimate
	tweakCache  map[string][]byte
}

func (f *fakeRepo) Ping(context.Context) error                       { return nil }
func (f *fakeRepo) DeleteDish(context.Context, uuid.UUID, uuid.UUID) error { return nil }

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

func (f *fakeRepo) CreateUser(_ context.Context, email, displayName, passwordHash string) (store.UserAccount, error) {
	if _, exists := f.users[email]; exists {
		return store.UserAccount{}, store.ErrEmailExists
	}
	u := store.UserAccount{ID: uuid.New(), Email: email, DisplayName: displayName, PasswordHash: passwordHash}
	f.users[email] = u
	f.usersByID[u.ID] = u
	return u, nil
}

func (f *fakeRepo) GetUserByEmail(_ context.Context, email string) (store.UserAccount, error) {
	u, ok := f.users[email]
	if !ok {
		return store.UserAccount{}, store.ErrNotFound
	}
	return u, nil
}

func (f *fakeRepo) GetUserByID(_ context.Context, id uuid.UUID) (store.UserAccount, error) {
	u, ok := f.usersByID[id]
	if !ok {
		return store.UserAccount{}, store.ErrNotFound
	}
	return u, nil
}

func (f *fakeRepo) CheckAndConsumeAIQuota(_ context.Context, userID uuid.UUID, dailyLimit int) (store.AIQuotaStatus, bool, error) {
	cur := f.aiUsed[userID]
	if cur >= dailyLimit {
		return store.AIQuotaStatus{Used: cur, Limit: dailyLimit, Remaining: 0}, false, nil
	}
	cur++
	f.aiUsed[userID] = cur
	return store.AIQuotaStatus{Used: cur, Limit: dailyLimit, Remaining: dailyLimit - cur}, true, nil
}

func (f *fakeRepo) GetAIQuotaStatus(_ context.Context, userID uuid.UUID, dailyLimit int) (store.AIQuotaStatus, error) {
	cur := f.aiUsed[userID]
	rem := dailyLimit - cur
	if rem < 0 {
		rem = 0
	}
	return store.AIQuotaStatus{Used: cur, Limit: dailyLimit, Remaining: rem}, nil
}

func (f *fakeRepo) GetCachedFoodEstimate(_ context.Context, normalizedQuery string) (store.CachedFoodEstimate, bool, error) {
	if f.foodCache == nil {
		return store.CachedFoodEstimate{}, false, nil
	}
	est, ok := f.foodCache[normalizedQuery]
	return est, ok, nil
}

func (f *fakeRepo) SaveCachedFoodEstimate(_ context.Context, normalizedQuery string, est store.CachedFoodEstimate) error {
	if f.foodCache == nil {
		f.foodCache = map[string]store.CachedFoodEstimate{}
	}
	f.foodCache[normalizedQuery] = est
	return nil
}

func (f *fakeRepo) GetCachedTweakProposal(_ context.Context, versionID uuid.UUID, goal string) ([]byte, bool, error) {
	if f.tweakCache == nil {
		return nil, false, nil
	}
	raw, ok := f.tweakCache[versionID.String()+":"+goal]
	return raw, ok, nil
}

func (f *fakeRepo) SaveCachedTweakProposal(_ context.Context, versionID uuid.UUID, goal string, proposalJSON []byte) error {
	if f.tweakCache == nil {
		f.tweakCache = map[string][]byte{}
	}
	f.tweakCache[versionID.String()+":"+goal] = proposalJSON
	return nil
}

func TestAICacheHitsServeWithoutGemini(t *testing.T) {
	verID := uuid.New()
	repo := &fakeRepo{
		ingredients: map[uuid.UUID]domain.Ingredient{},
		versions:    map[uuid.UUID]domain.RecipeVersion{},
		users:       map[string]store.UserAccount{},
		usersByID:   map[uuid.UUID]store.UserAccount{},
		aiUsed:      map[uuid.UUID]int{},
		foodCache: map[string]store.CachedFoodEstimate{
			"2 aloo parathas with curd": {
				Label:       "2 Aloo Parathas with Curd",
				ServingNote: "~260g total",
				Macros:      domain.Macros{Kcal: 510, ProteinG: 13, CarbsG: 65, FatG: 20, FiberG: 6},
			},
		},
		tweakCache: map[string][]byte{
			verID.String() + ":lower_calorie": []byte(`{"version_id":"` + verID.String() + `","goal":"lower_calorie","source":"gemini","suggestions":[]}`),
		},
	}
	srv := NewServer(repo, nil, nil, ServerOptions{AuthRequired: false}, slog.Default())

	// 1. Food estimate cache hit (even with extra spaces & mixed case, and empty Gemini API key)
	foodReq := httptest.NewRequest(http.MethodPost, "/api/v1/foods/estimate", bytes.NewBufferString(`{"query":"  2  Aloo   Parathas WITH curd "}`))
	foodRec := httptest.NewRecorder()
	srv.ServeHTTP(foodRec, foodReq)
	if foodRec.Code != http.StatusOK || foodRec.Header().Get("X-Cache") != "HIT" {
		t.Fatalf("expected 200 X-Cache=HIT for food estimate, got %d header=%q body=%s", foodRec.Code, foodRec.Header().Get("X-Cache"), foodRec.Body.String())
	}

	// 2. Healthier Swaps cache hit (bypasses version/ingredient lookups + Gemini completely)
	tweakReq := httptest.NewRequest(http.MethodPost, "/api/v1/versions/"+verID.String()+"/suggest-tweaks", bytes.NewBufferString(`{"goal":"lower_calorie"}`))
	tweakRec := httptest.NewRecorder()
	srv.ServeHTTP(tweakRec, tweakReq)
	if tweakRec.Code != http.StatusOK || tweakRec.Header().Get("X-Cache") != "HIT" {
		t.Fatalf("expected 200 X-Cache=HIT for suggest-tweaks, got %d header=%q body=%s", tweakRec.Code, tweakRec.Header().Get("X-Cache"), tweakRec.Body.String())
	}
}

func TestAuthAndProtectedEndpoints(t *testing.T) {
	eggID := uuid.New()
	repo := &fakeRepo{
		ingredients: map[uuid.UUID]domain.Ingredient{
			eggID: {
				ID: eggID, Name: "Whole Egg", KcalPer100g: 143, ProteinPer100: 12.6,
				CarbsPer100: 0.7, FatPer100: 9.5, PricePerKgINR: 150, UnitGrams: map[string]float64{"piece": 50},
			},
		},
		versions:  map[uuid.UUID]domain.RecipeVersion{},
		users:     map[string]store.UserAccount{},
		usersByID: map[uuid.UUID]store.UserAccount{},
		aiUsed:    map[uuid.UUID]int{},
	}

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	srv := NewServer(repo, nil, func(context.Context) error { return nil }, ServerOptions{
		JWTSecret:    "test-secret",
		AuthRequired: true,
		AIDailyLimit: 2,
	}, logger)

	// 1. Unauthenticated access blocked when AuthRequired=true
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without JWT, got %d", rec.Code)
	}

	// 2. Register a new friend account
	regBody, _ := json.Marshal(registerRequest{
		Email: "friend@example.com", Password: "password123", DisplayName: "Priya",
	})
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/register", bytes.NewReader(regBody)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /auth/register = %d, want 201: %s", rec.Code, rec.Body.String())
	}

	var authResp struct {
		Token string            `json:"token"`
		User  store.UserAccount `json:"user"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &authResp); err != nil || authResp.Token == "" {
		t.Fatalf("expected JWT token, got err=%v body=%s", err, rec.Body.String())
	}

	// 3. Authenticated /auth/me succeeds and returns AI quota
	req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	req.Header.Set("Authorization", "Bearer "+authResp.Token)
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /auth/me = %d, want 200: %s", rec.Code, rec.Body.String())
	}

	// 4. Authenticated live recipe preview
	body, _ := json.Marshal(previewRecipeRequest{
		Servings: 2,
		Ingredients: []store.IngredientInput{
			{IngredientID: &eggID, DisplayName: "Whole Egg", Quantity: 4, Unit: "pieces"},
		},
	})
	req = httptest.NewRequest(http.MethodPost, "/api/v1/recipes/preview", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+authResp.Token)
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/recipes/preview = %d, want 200", rec.Code)
	}
}
