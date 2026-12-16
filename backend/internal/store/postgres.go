package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/forklab/backend/internal/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("not found")

// DefaultDevUserID matches the seeded chef@forklab.local user until JWT auth is added.
var DefaultDevUserID = uuid.MustParse("00000000-0000-0000-0000-000000000001")

// Store wraps PostgreSQL access for ForkLab.
type Store struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

func (s *Store) Ping(ctx context.Context) error {
	return s.pool.Ping(ctx)
}

// IngredientInput is used when creating/committing recipe version ingredients.
type IngredientInput struct {
	IngredientID *uuid.UUID `json:"ingredient_id,omitempty"`
	DisplayName  string     `json:"display_name"`
	RawText      string     `json:"raw_text,omitempty"`
	Quantity     float64    `json:"quantity"`
	Unit         string     `json:"unit"`
}

// CreateDishInput defines payload to create a dish with its initial main branch & v1.0 commit.
type CreateDishInput struct {
	UserID        uuid.UUID           `json:"-"`
	Title         string              `json:"title"`
	Description   string              `json:"description"`
	Status        string              `json:"status"`
	SourceURL     string              `json:"source_url"`
	Tags          []string            `json:"tags"`
	Servings      float64             `json:"servings"`
	PrepMinutes   int                 `json:"prep_minutes"`
	CookMinutes   int                 `json:"cook_minutes"`
	CommitMessage string              `json:"commit_message"`
	Steps         []domain.RecipeStep `json:"steps"`
	Ingredients   []IngredientInput   `json:"ingredients"`
}

// CreateVersionInput defines payload to commit a new immutable version onto a branch.
type CreateVersionInput struct {
	DishID        uuid.UUID           `json:"-"`
	BranchID      uuid.UUID           `json:"branch_id"`
	VersionLabel  string              `json:"version_label"`
	CommitMessage string              `json:"commit_message"`
	Servings      float64             `json:"servings"`
	PrepMinutes   int                 `json:"prep_minutes"`
	CookMinutes   int                 `json:"cook_minutes"`
	Steps         []domain.RecipeStep `json:"steps"`
	Ingredients   []IngredientInput   `json:"ingredients"`
}

// SearchIngredients performs fuzzy search over canonical names and aliases.
func (s *Store) SearchIngredients(ctx context.Context, query string, limit int) ([]domain.Ingredient, error) {
	if limit <= 0 || limit > 100 {
		limit = 25
	}
	q := strings.TrimSpace(query)

	var rows pgx.Rows
	var err error
	if q == "" {
		rows, err = s.pool.Query(ctx, `
			SELECT id, name, category, aliases,
			       kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g,
			       price_per_kg_inr, unit_grams, source
			FROM ingredients
			ORDER BY category, name
			LIMIT $1
		`, limit)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT id, name, category, aliases,
			       kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g,
			       price_per_kg_inr, unit_grams, source
			FROM ingredients
			WHERE name ILIKE '%' || $1 || '%'
			   OR EXISTS (SELECT 1 FROM unnest(aliases) a WHERE a ILIKE '%' || $1 || '%')
			   OR similarity(name, $1) > 0.25
			ORDER BY similarity(name, $1) DESC, name
			LIMIT $2
		`, q, limit)
	}
	if err != nil {
		return nil, fmt.Errorf("search ingredients: %w", err)
	}
	defer rows.Close()

	return scanIngredients(rows)
}

// GetIngredientsByIDs fetches ingredients keyed by UUID for fast macro/cost resolution.
func (s *Store) GetIngredientsByIDs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]domain.Ingredient, error) {
	result := make(map[uuid.UUID]domain.Ingredient, len(ids))
	if len(ids) == 0 {
		return result, nil
	}

	rows, err := s.pool.Query(ctx, `
		SELECT id, name, category, aliases,
		       kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g,
		       price_per_kg_inr, unit_grams, source
		FROM ingredients
		WHERE id = ANY($1)
	`, ids)
	if err != nil {
		return nil, fmt.Errorf("get ingredients by ids: %w", err)
	}
	defer rows.Close()

	items, err := scanIngredients(rows)
	if err != nil {
		return nil, err
	}
	for _, ing := range items {
		result[ing.ID] = ing
	}
	return result, nil
}

// CreateIngredient adds a custom ingredient to the canonical library.
func (s *Store) CreateIngredient(ctx context.Context, ing domain.Ingredient) (domain.Ingredient, error) {
	if ing.Aliases == nil {
		ing.Aliases = []string{}
	}
	if ing.UnitGrams == nil {
		ing.UnitGrams = map[string]float64{}
	}
	if ing.Category == "" {
		ing.Category = "general"
	}
	if ing.Source == "" {
		ing.Source = "custom"
	}

	unitJSON, err := json.Marshal(ing.UnitGrams)
	if err != nil {
		return domain.Ingredient{}, fmt.Errorf("marshal unit_grams: %w", err)
	}

	err = s.pool.QueryRow(ctx, `
		INSERT INTO ingredients (
			name, category, aliases,
			kcal_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g,
			price_per_kg_inr, unit_grams, source
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
		RETURNING id
	`, ing.Name, ing.Category, ing.Aliases,
		ing.KcalPer100g, ing.ProteinPer100, ing.CarbsPer100, ing.FatPer100, ing.FiberPer100,
		ing.PricePerKgINR, unitJSON, ing.Source,
	).Scan(&ing.ID)
	if err != nil {
		return domain.Ingredient{}, fmt.Errorf("insert ingredient: %w", err)
	}
	return ing, nil
}

// ResolveVersionIngredients hydrates ingredient references and resolves gram weights.
func (s *Store) ResolveVersionIngredients(ctx context.Context, inputs []IngredientInput) ([]domain.VersionIngredient, error) {
	ids := make([]uuid.UUID, 0, len(inputs))
	for _, in := range inputs {
		if in.IngredientID != nil {
			ids = append(ids, *in.IngredientID)
		}
	}

	ingMap, err := s.GetIngredientsByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}

	resolved := make([]domain.VersionIngredient, 0, len(inputs))
	for i, in := range inputs {
		var ingPtr *domain.Ingredient
		displayName := strings.TrimSpace(in.DisplayName)
		if in.IngredientID != nil {
			if found, ok := ingMap[*in.IngredientID]; ok {
				copyFound := found
				ingPtr = &copyFound
				if displayName == "" {
					displayName = found.Name
				}
			}
		}

		grams, confidence, err := domain.ResolveGrams(in.Quantity, in.Unit, ingPtr)
		if err != nil {
			return nil, fmt.Errorf("ingredient %q: %w", displayName, err)
		}
		if ingPtr == nil {
			confidence = domain.ConfidenceNeedsReview
		}

		resolved = append(resolved, domain.VersionIngredient{
			IngredientID:  in.IngredientID,
			DisplayName:   displayName,
			RawText:       in.RawText,
			Quantity:      in.Quantity,
			Unit:          domain.NormalizeUnit(in.Unit),
			ResolvedGrams: grams,
			Confidence:    confidence,
			SortOrder:     i + 1,
			Ingredient:    ingPtr,
		})
	}
	return resolved, nil
}

// CreateDishWithInitialVersion atomically creates a dish, its `main` branch, and its `v1.0` commit.
func (s *Store) CreateDishWithInitialVersion(ctx context.Context, input CreateDishInput) (domain.Dish, domain.RecipeVersion, error) {
	if input.UserID == uuid.Nil {
		input.UserID = DefaultDevUserID
	}
	if input.Status == "" {
		input.Status = "testing"
	}
	if input.Servings <= 0 {
		input.Servings = 1
	}
	if input.Tags == nil {
		input.Tags = []string{}
	}
	if input.CommitMessage == "" {
		input.CommitMessage = "Initial recipe"
	}

	resolvedItems, err := s.ResolveVersionIngredients(ctx, input.Ingredients)
	if err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, err
	}
	summary, err := domain.CalculateRecipeSummary(resolvedItems, input.Servings)
	if err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, err
	}

	stepsJSON, err := json.Marshal(input.Steps)
	if err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, fmt.Errorf("marshal steps: %w", err)
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	var dish domain.Dish
	err = tx.QueryRow(ctx, `
		INSERT INTO dishes (user_id, title, description, status, source_url, tags)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, user_id, title, description, status, source_url, tags, created_at, updated_at
	`, input.UserID, input.Title, input.Description, input.Status, input.SourceURL, input.Tags).Scan(
		&dish.ID, &dish.UserID, &dish.Title, &dish.Description, &dish.Status,
		&dish.SourceURL, &dish.Tags, &dish.CreatedAt, &dish.UpdatedAt,
	)
	if err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, fmt.Errorf("insert dish: %w", err)
	}

	var branch domain.Branch
	err = tx.QueryRow(ctx, `
		INSERT INTO branches (dish_id, name)
		VALUES ($1, 'main')
		RETURNING id, dish_id, name, created_at
	`, dish.ID).Scan(&branch.ID, &branch.DishID, &branch.Name, &branch.CreatedAt)
	if err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, fmt.Errorf("insert main branch: %w", err)
	}

	var ver domain.RecipeVersion
	err = tx.QueryRow(ctx, `
		INSERT INTO recipe_versions (
			dish_id, branch_id, version_label, commit_message,
			servings, prep_minutes, cook_minutes, steps,
			total_kcal, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_cost_inr
		) VALUES ($1, $2, 'v1.0', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
		RETURNING id, dish_id, branch_id, version_label, commit_message,
		          servings, prep_minutes, cook_minutes, created_at
	`, dish.ID, branch.ID, input.CommitMessage,
		input.Servings, input.PrepMinutes, input.CookMinutes, stepsJSON,
		summary.TotalMacros.Kcal, summary.TotalMacros.ProteinG, summary.TotalMacros.CarbsG,
		summary.TotalMacros.FatG, summary.TotalMacros.FiberG, summary.TotalCostINR,
	).Scan(
		&ver.ID, &ver.DishID, &ver.BranchID, &ver.VersionLabel, &ver.CommitMessage,
		&ver.Servings, &ver.PrepMinutes, &ver.CookMinutes, &ver.CreatedAt,
	)
	if err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, fmt.Errorf("insert initial version: %w", err)
	}

	if err := insertVersionIngredients(ctx, tx, ver.ID, resolvedItems); err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, err
	}

	if _, err := tx.Exec(ctx, `UPDATE branches SET head_version_id = $1 WHERE id = $2`, ver.ID, branch.ID); err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, fmt.Errorf("update branch head: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE dishes SET default_branch_id = $1 WHERE id = $2`, branch.ID, dish.ID); err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, fmt.Errorf("update dish default branch: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.Dish{}, domain.RecipeVersion{}, fmt.Errorf("commit tx: %w", err)
	}

	branch.HeadVersionID = &ver.ID
	dish.DefaultBranchID = &branch.ID
	dish.Branches = []domain.Branch{branch}

	ver.Steps = input.Steps
	ver.Ingredients = resolvedItems
	ver.TotalMacros = summary.TotalMacros
	ver.PerServing = summary.PerServingMacros
	ver.TotalCostINR = summary.TotalCostINR
	ver.CostPerServing = summary.CostPerServingINR

	return dish, ver, nil
}

// ListDishes returns dishes for a user, optionally filtered by status.
func (s *Store) ListDishes(ctx context.Context, userID uuid.UUID, status string) ([]domain.Dish, error) {
	if userID == uuid.Nil {
		userID = DefaultDevUserID
	}

	var rows pgx.Rows
	var err error
	if status != "" {
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, title, description, status, source_url, tags, default_branch_id, created_at, updated_at
			FROM dishes
			WHERE user_id = $1 AND status = $2
			ORDER BY updated_at DESC
		`, userID, status)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT id, user_id, title, description, status, source_url, tags, default_branch_id, created_at, updated_at
			FROM dishes
			WHERE user_id = $1
			ORDER BY updated_at DESC
		`, userID)
	}
	if err != nil {
		return nil, fmt.Errorf("list dishes: %w", err)
	}
	defer rows.Close()

	dishes := make([]domain.Dish, 0)
	for rows.Next() {
		var d domain.Dish
		if err := rows.Scan(
			&d.ID, &d.UserID, &d.Title, &d.Description, &d.Status,
			&d.SourceURL, &d.Tags, &d.DefaultBranchID, &d.CreatedAt, &d.UpdatedAt,
		); err != nil {
			return nil, err
		}
		dishes = append(dishes, d)
	}
	return dishes, rows.Err()
}

// GetDishDetail loads a dish along with its branches and recent versions.
func (s *Store) GetDishDetail(ctx context.Context, dishID uuid.UUID) (domain.Dish, []domain.RecipeVersion, error) {
	var dish domain.Dish
	err := s.pool.QueryRow(ctx, `
		SELECT id, user_id, title, description, status, source_url, tags, default_branch_id, created_at, updated_at
		FROM dishes
		WHERE id = $1
	`, dishID).Scan(
		&dish.ID, &dish.UserID, &dish.Title, &dish.Description, &dish.Status,
		&dish.SourceURL, &dish.Tags, &dish.DefaultBranchID, &dish.CreatedAt, &dish.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.Dish{}, nil, ErrNotFound
	}
	if err != nil {
		return domain.Dish{}, nil, fmt.Errorf("get dish: %w", err)
	}

	bRows, err := s.pool.Query(ctx, `
		SELECT id, dish_id, name, head_version_id, created_at
		FROM branches
		WHERE dish_id = $1
		ORDER BY created_at ASC
	`, dishID)
	if err != nil {
		return domain.Dish{}, nil, fmt.Errorf("list branches: %w", err)
	}
	defer bRows.Close()

	for bRows.Next() {
		var b domain.Branch
		if err := bRows.Scan(&b.ID, &b.DishID, &b.Name, &b.HeadVersionID, &b.CreatedAt); err != nil {
			return domain.Dish{}, nil, err
		}
		dish.Branches = append(dish.Branches, b)
	}

	vRows, err := s.pool.Query(ctx, `
		SELECT id, dish_id, branch_id, parent_version_id, version_label, commit_message,
		       servings, prep_minutes, cook_minutes, steps,
		       total_kcal, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_cost_inr,
		       created_at
		FROM recipe_versions
		WHERE dish_id = $1
		ORDER BY created_at DESC
	`, dishID)
	if err != nil {
		return domain.Dish{}, nil, fmt.Errorf("list versions: %w", err)
	}
	defer vRows.Close()

	versions := make([]domain.RecipeVersion, 0)
	for vRows.Next() {
		v, err := scanRecipeVersion(vRows)
		if err != nil {
			return domain.Dish{}, nil, err
		}
		versions = append(versions, v)
	}

	return dish, versions, vRows.Err()
}

// CreateBranch forks a new experiment branch pointing at fromVersionID.
func (s *Store) CreateBranch(ctx context.Context, dishID uuid.UUID, name string, fromVersionID *uuid.UUID) (domain.Branch, error) {
	cleanName := strings.ToLower(strings.TrimSpace(name))
	if cleanName == "" {
		return domain.Branch{}, fmt.Errorf("branch name is required")
	}

	var b domain.Branch
	err := s.pool.QueryRow(ctx, `
		INSERT INTO branches (dish_id, name, head_version_id)
		VALUES ($1, $2, $3)
		RETURNING id, dish_id, name, head_version_id, created_at
	`, dishID, cleanName, fromVersionID).Scan(&b.ID, &b.DishID, &b.Name, &b.HeadVersionID, &b.CreatedAt)
	if err != nil {
		return domain.Branch{}, fmt.Errorf("insert branch: %w", err)
	}
	return b, nil
}

// CreateVersion commits a new immutable recipe version on the target branch and advances HEAD.
func (s *Store) CreateVersion(ctx context.Context, input CreateVersionInput) (domain.RecipeVersion, error) {
	if input.Servings <= 0 {
		input.Servings = 1
	}

	resolvedItems, err := s.ResolveVersionIngredients(ctx, input.Ingredients)
	if err != nil {
		return domain.RecipeVersion{}, err
	}
	summary, err := domain.CalculateRecipeSummary(resolvedItems, input.Servings)
	if err != nil {
		return domain.RecipeVersion{}, err
	}

	stepsJSON, err := json.Marshal(input.Steps)
	if err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("marshal steps: %w", err)
	}

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	var parentID *uuid.UUID
	err = tx.QueryRow(ctx, `
		SELECT head_version_id FROM branches WHERE id = $1 AND dish_id = $2 FOR UPDATE
	`, input.BranchID, input.DishID).Scan(&parentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.RecipeVersion{}, ErrNotFound
	}
	if err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("lock branch: %w", err)
	}

	label := strings.TrimSpace(input.VersionLabel)
	if label == "" {
		var count int
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM recipe_versions WHERE branch_id = $1`, input.BranchID).Scan(&count); err != nil {
			return domain.RecipeVersion{}, err
		}
		label = fmt.Sprintf("v1.%d", count)
	}

	var ver domain.RecipeVersion
	err = tx.QueryRow(ctx, `
		INSERT INTO recipe_versions (
			dish_id, branch_id, parent_version_id, version_label, commit_message,
			servings, prep_minutes, cook_minutes, steps,
			total_kcal, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_cost_inr
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
		RETURNING id, dish_id, branch_id, parent_version_id, version_label, commit_message,
		          servings, prep_minutes, cook_minutes, created_at
	`, input.DishID, input.BranchID, parentID, label, input.CommitMessage,
		input.Servings, input.PrepMinutes, input.CookMinutes, stepsJSON,
		summary.TotalMacros.Kcal, summary.TotalMacros.ProteinG, summary.TotalMacros.CarbsG,
		summary.TotalMacros.FatG, summary.TotalMacros.FiberG, summary.TotalCostINR,
	).Scan(
		&ver.ID, &ver.DishID, &ver.BranchID, &ver.ParentVersionID, &ver.VersionLabel, &ver.CommitMessage,
		&ver.Servings, &ver.PrepMinutes, &ver.CookMinutes, &ver.CreatedAt,
	)
	if err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("insert version: %w", err)
	}

	if err := insertVersionIngredients(ctx, tx, ver.ID, resolvedItems); err != nil {
		return domain.RecipeVersion{}, err
	}

	if _, err := tx.Exec(ctx, `UPDATE branches SET head_version_id = $1 WHERE id = $2`, ver.ID, input.BranchID); err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("advance branch head: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE dishes SET updated_at = NOW() WHERE id = $1`, input.DishID); err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("touch dish: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("commit tx: %w", err)
	}

	ver.Steps = input.Steps
	ver.Ingredients = resolvedItems
	ver.TotalMacros = summary.TotalMacros
	ver.PerServing = summary.PerServingMacros
	ver.TotalCostINR = summary.TotalCostINR
	ver.CostPerServing = summary.CostPerServingINR
	return ver, nil
}

// GetVersionWithIngredients fetches an immutable recipe version and all of its ingredients.
func (s *Store) GetVersionWithIngredients(ctx context.Context, versionID uuid.UUID) (domain.RecipeVersion, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT id, dish_id, branch_id, parent_version_id, version_label, commit_message,
		       servings, prep_minutes, cook_minutes, steps,
		       total_kcal, total_protein_g, total_carbs_g, total_fat_g, total_fiber_g, total_cost_inr,
		       created_at
		FROM recipe_versions
		WHERE id = $1
	`, versionID)

	ver, err := scanRecipeVersion(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.RecipeVersion{}, ErrNotFound
	}
	if err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("get version: %w", err)
	}

	rows, err := s.pool.Query(ctx, `
		SELECT id, ingredient_id, display_name, raw_text, quantity, unit, resolved_grams, confidence, sort_order
		FROM version_ingredients
		WHERE version_id = $1
		ORDER BY sort_order ASC
	`, versionID)
	if err != nil {
		return domain.RecipeVersion{}, fmt.Errorf("get version ingredients: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var vi domain.VersionIngredient
		if err := rows.Scan(
			&vi.ID, &vi.IngredientID, &vi.DisplayName, &vi.RawText,
			&vi.Quantity, &vi.Unit, &vi.ResolvedGrams, &vi.Confidence, &vi.SortOrder,
		); err != nil {
			return domain.RecipeVersion{}, err
		}
		ver.Ingredients = append(ver.Ingredients, vi)
	}

	return ver, rows.Err()
}

func insertVersionIngredients(ctx context.Context, tx pgx.Tx, versionID uuid.UUID, items []domain.VersionIngredient) error {
	for i := range items {
		err := tx.QueryRow(ctx, `
			INSERT INTO version_ingredients (
				version_id, ingredient_id, display_name, raw_text,
				quantity, unit, resolved_grams, confidence, sort_order
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			RETURNING id
		`, versionID, items[i].IngredientID, items[i].DisplayName, items[i].RawText,
			items[i].Quantity, items[i].Unit, items[i].ResolvedGrams, items[i].Confidence, items[i].SortOrder,
		).Scan(&items[i].ID)
		if err != nil {
			return fmt.Errorf("insert version ingredient %q: %w", items[i].DisplayName, err)
		}
	}
	return nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanRecipeVersion(r rowScanner) (domain.RecipeVersion, error) {
	var v domain.RecipeVersion
	var stepsRaw []byte
	err := r.Scan(
		&v.ID, &v.DishID, &v.BranchID, &v.ParentVersionID, &v.VersionLabel, &v.CommitMessage,
		&v.Servings, &v.PrepMinutes, &v.CookMinutes, &stepsRaw,
		&v.TotalMacros.Kcal, &v.TotalMacros.ProteinG, &v.TotalMacros.CarbsG,
		&v.TotalMacros.FatG, &v.TotalMacros.FiberG, &v.TotalCostINR,
		&v.CreatedAt,
	)
	if err != nil {
		return domain.RecipeVersion{}, err
	}
	if len(stepsRaw) > 0 {
		_ = json.Unmarshal(stepsRaw, &v.Steps)
	}
	if v.Servings > 0 {
		v.PerServing = domain.Macros{
			Kcal:     round2(v.TotalMacros.Kcal / v.Servings),
			ProteinG: round2(v.TotalMacros.ProteinG / v.Servings),
			CarbsG:   round2(v.TotalMacros.CarbsG / v.Servings),
			FatG:     round2(v.TotalMacros.FatG / v.Servings),
			FiberG:   round2(v.TotalMacros.FiberG / v.Servings),
		}
		v.CostPerServing = round2(v.TotalCostINR / v.Servings)
	}
	return v, nil
}

func scanIngredients(rows pgx.Rows) ([]domain.Ingredient, error) {
	items := make([]domain.Ingredient, 0)
	for rows.Next() {
		var ing domain.Ingredient
		var unitRaw []byte
		if err := rows.Scan(
			&ing.ID, &ing.Name, &ing.Category, &ing.Aliases,
			&ing.KcalPer100g, &ing.ProteinPer100, &ing.CarbsPer100, &ing.FatPer100, &ing.FiberPer100,
			&ing.PricePerKgINR, &unitRaw, &ing.Source,
		); err != nil {
			return nil, err
		}
		ing.UnitGrams = map[string]float64{}
		if len(unitRaw) > 0 {
			_ = json.Unmarshal(unitRaw, &ing.UnitGrams)
		}
		items = append(items, ing)
	}
	return items, rows.Err()
}

// DeleteDish removes a dish owned by userID along with its branches and versions.
func (s *Store) DeleteDish(ctx context.Context, userID, dishID uuid.UUID) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `UPDATE dishes SET default_branch_id = NULL WHERE id = $1 AND user_id = $2`, dishID, userID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE branches SET head_version_id = NULL WHERE dish_id = $1`, dishID); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `DELETE FROM dishes WHERE id = $1 AND user_id = $2`, dishID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return tx.Commit(ctx)
}

func round2(v float64) float64 {
	return float64(int64(v*100+0.5)) / 100
}
