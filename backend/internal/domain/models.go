package domain

import (
	"time"

	"github.com/google/uuid"
)

// Macros holds nutritional values for a recipe, serving, or meal log entry.
type Macros struct {
	Kcal     float64 `json:"kcal"`
	ProteinG float64 `json:"protein_g"`
	CarbsG   float64 `json:"carbs_g"`
	FatG     float64 `json:"fat_g"`
	FiberG   float64 `json:"fiber_g"`
}

// Ingredient represents a canonical item in the nutrition & pricing library.
type Ingredient struct {
	ID            uuid.UUID          `json:"id"`
	Name          string             `json:"name"`
	Category      string             `json:"category"`
	Aliases       []string           `json:"aliases"`
	KcalPer100g   float64            `json:"kcal_per_100g"`
	ProteinPer100 float64            `json:"protein_per_100g"`
	CarbsPer100   float64            `json:"carbs_per_100g"`
	FatPer100     float64            `json:"fat_per_100g"`
	FiberPer100   float64            `json:"fiber_per_100g"`
	PricePerKgINR float64            `json:"price_per_kg_inr"`
	UnitGrams     map[string]float64 `json:"unit_grams"`
	Source        string             `json:"source"`
}

// RecipeStep represents a single ordered cooking instruction.
type RecipeStep struct {
	Order       int    `json:"order"`
	Instruction string `json:"instruction"`
	DurationMin int    `json:"duration_min,omitempty"`
}

// VersionIngredient is a single ingredient line item on an immutable recipe commit.
type VersionIngredient struct {
	ID            uuid.UUID   `json:"id,omitempty"`
	IngredientID  *uuid.UUID  `json:"ingredient_id,omitempty"`
	DisplayName   string      `json:"display_name"`
	RawText       string      `json:"raw_text,omitempty"`
	Quantity      float64     `json:"quantity"`
	Unit          string      `json:"unit"`
	ResolvedGrams float64     `json:"resolved_grams"`
	Confidence    string      `json:"confidence"` // exact | estimated | needs_review
	SortOrder     int         `json:"sort_order"`
	Ingredient    *Ingredient `json:"-"` // Optional hydrated reference used during calculation
}

// RecipeVersion is an immutable Git-like commit of a dish.
type RecipeVersion struct {
	ID              uuid.UUID           `json:"id"`
	DishID          uuid.UUID           `json:"dish_id"`
	BranchID        uuid.UUID           `json:"branch_id"`
	ParentVersionID *uuid.UUID          `json:"parent_version_id,omitempty"`
	VersionLabel    string              `json:"version_label"`
	CommitMessage   string              `json:"commit_message"`
	Servings        float64             `json:"servings"`
	PrepMinutes     int                 `json:"prep_minutes"`
	CookMinutes     int                 `json:"cook_minutes"`
	Steps           []RecipeStep        `json:"steps"`
	Ingredients     []VersionIngredient `json:"ingredients,omitempty"`
	TotalMacros     Macros              `json:"total_macros"`
	PerServing      Macros              `json:"per_serving_macros"`
	TotalCostINR    float64             `json:"total_cost_inr"`
	CostPerServing  float64             `json:"cost_per_serving_inr"`
	CreatedAt       time.Time           `json:"created_at"`
}

// Branch is a named line of recipe experimentation (e.g. main, high-protein, cafe-style).
type Branch struct {
	ID            uuid.UUID  `json:"id"`
	DishID        uuid.UUID  `json:"dish_id"`
	Name          string     `json:"name"`
	HeadVersionID *uuid.UUID `json:"head_version_id,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
}

// Dish is the top-level repository container for a culinary recipe.
type Dish struct {
	ID              uuid.UUID  `json:"id"`
	UserID          uuid.UUID  `json:"user_id"`
	Title           string     `json:"title"`
	Description     string     `json:"description"`
	Status          string     `json:"status"` // to_try | testing | perfected
	SourceURL       string     `json:"source_url"`
	Tags            []string   `json:"tags"`
	DefaultBranchID *uuid.UUID `json:"default_branch_id,omitempty"`
	Branches        []Branch   `json:"branches,omitempty"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
}

// DishSummary enriches a Dish with its active branch head macros, cost, and rating for the library view.
type DishSummary struct {
	Dish
	HeadVersionID    *uuid.UUID `json:"head_version_id,omitempty"`
	HeadVersionLabel string     `json:"head_version_label,omitempty"`
	PerServing       Macros     `json:"per_serving_macros"`
	CostPerServing   float64    `json:"cost_per_serving_inr"`
	AvgRating        *float64   `json:"avg_rating,omitempty"`
	BranchCount      int        `json:"branch_count"`
}

// UserTargets holds daily nutritional goals.
type UserTargets struct {
	UserID       uuid.UUID `json:"user_id"`
	DisplayName  string    `json:"display_name"`
	DailyKcal    float64   `json:"daily_kcal_target"`
	ProteinG     float64   `json:"protein_target_g"`
	CarbsG       float64   `json:"carbs_target_g"`
	FatG         float64   `json:"fat_target_g"`
}

// CookLog stores post-cook tasting notes, flavor scores, and an optional dish photo.
type CookLog struct {
	ID            uuid.UUID          `json:"id"`
	VersionID     uuid.UUID          `json:"version_id"`
	UserID        uuid.UUID          `json:"user_id"`
	Rating        float64            `json:"rating"`
	Notes         string             `json:"notes"`
	FlavorProfile map[string]float64 `json:"flavor_profile"`
	PhotoURL      string             `json:"photo_url,omitempty"`
	CookedAt      time.Time          `json:"cooked_at"`
}

// DailyMealLog stores an immutable daily intake entry (from a recipe version or quick-add).
type DailyMealLog struct {
	ID              uuid.UUID  `json:"id"`
	UserID          uuid.UUID  `json:"user_id"`
	LogDate         string     `json:"log_date"` // YYYY-MM-DD
	MealSlot        string     `json:"meal_slot"`
	VersionID       *uuid.UUID `json:"version_id,omitempty"`
	Label           string     `json:"label"`
	Servings        float64    `json:"servings"`
	SnapshotMacros  Macros     `json:"snapshot_macros"`
	SnapshotCostINR float64    `json:"snapshot_cost_inr"`
	LoggedAt        time.Time  `json:"logged_at"`
}

// DailyTrendPoint summarizes one day's intake for the 7-day consistency chart.
type DailyTrendPoint struct {
	Date     string  `json:"date"`
	Kcal     float64 `json:"kcal"`
	ProteinG float64 `json:"protein_g"`
	CarbsG   float64 `json:"carbs_g"`
	FatG     float64 `json:"fat_g"`
	CostINR  float64 `json:"cost_inr"`
}

// DailySummary aggregates targets, consumed macros, remaining allowance, meals, and 7-day trend.
type DailySummary struct {
	Date      string            `json:"date"`
	Targets   UserTargets       `json:"targets"`
	Consumed  Macros            `json:"consumed"`
	Remaining Macros            `json:"remaining"`
	TotalCost float64           `json:"total_cost_inr"`
	Meals     []DailyMealLog    `json:"meals"`
	Trend7d   []DailyTrendPoint `json:"trend_7d"`
}

// ImportJob tracks an asynchronous Instagram Reel / recipe URL extraction job.
type ImportJob struct {
	ID            uuid.UUID  `json:"id"`
	UserID        uuid.UUID  `json:"user_id"`
	SourceURL     string     `json:"source_url"`
	Status        string     `json:"status"` // queued | extracting | ready | failed
	DishID        *uuid.UUID `json:"dish_id,omitempty"`
	RawCaption    string     `json:"raw_caption,omitempty"`
	RawTranscript string     `json:"raw_transcript,omitempty"`
	ErrorMessage  string     `json:"error_message,omitempty"`
	CreatedAt     time.Time  `json:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at"`
}

