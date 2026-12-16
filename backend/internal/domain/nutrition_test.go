package domain

import (
	"math"
	"testing"

	"github.com/google/uuid"
)

func TestResolveGrams(t *testing.T) {
	dahi := &Ingredient{
		Name:      "Curd / Dahi",
		UnitGrams: map[string]float64{"katori": 150, "tbsp": 15},
	}
	ghee := &Ingredient{
		Name:      "Desi Ghee",
		UnitGrams: map[string]float64{"tbsp": 14, "tsp": 4.7},
	}

	tests := []struct {
		name       string
		qty        float64
		unit       string
		ing        *Ingredient
		wantGrams  float64
		wantConf   string
		expectFail bool
	}{
		{
			name:      "direct grams exact",
			qty:       200,
			unit:      "gms",
			ing:       dahi,
			wantGrams: 200,
			wantConf:  ConfidenceExact,
		},
		{
			name:      "ingredient-specific katori override",
			qty:       1.5,
			unit:      "Katoris",
			ing:       dahi,
			wantGrams: 225,
			wantConf:  ConfidenceExact,
		},
		{
			name:      "ingredient-specific tbsp density for ghee",
			qty:       2,
			unit:      "Tablespoons",
			ing:       ghee,
			wantGrams: 28,
			wantConf:  ConfidenceExact,
		},
		{
			name:      "volume fallback when override missing",
			qty:       1,
			unit:      "cup",
			ing:       ghee,
			wantGrams: 240,
			wantConf:  ConfidenceEstimated,
		},
		{
			name:      "vague reel measurement flagged for review",
			qty:       1,
			unit:      "as needed",
			ing:       dahi,
			wantGrams: 0,
			wantConf:  ConfidenceNeedsReview,
		},
		{
			name:       "negative quantity rejected",
			qty:        -10,
			unit:       "g",
			ing:        dahi,
			expectFail: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			grams, conf, err := ResolveGrams(tc.qty, tc.unit, tc.ing)
			if tc.expectFail {
				if err == nil {
					t.Fatalf("expected error, got nil")
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if math.Abs(grams-tc.wantGrams) > 0.01 {
				t.Errorf("grams = %v, want %v", grams, tc.wantGrams)
			}
			if conf != tc.wantConf {
				t.Errorf("confidence = %q, want %q", conf, tc.wantConf)
			}
		})
	}
}

func TestCalculateRecipeSummaryAndScaling(t *testing.T) {
	paneerID := uuid.New()
	gheeID := uuid.New()

	paneer := &Ingredient{
		ID:            paneerID,
		Name:          "Low-Fat Paneer",
		KcalPer100g:   175,
		ProteinPer100: 22,
		CarbsPer100:   2.5,
		FatPer100:     8.5,
		PricePerKgINR: 520,
	}
	ghee := &Ingredient{
		ID:            gheeID,
		Name:          "Desi Ghee",
		KcalPer100g:   900,
		FatPer100:     100,
		PricePerKgINR: 680,
		UnitGrams:     map[string]float64{"tbsp": 14},
	}

	items := []VersionIngredient{
		{
			IngredientID:  &paneerID,
			DisplayName:   "Low-Fat Paneer",
			Quantity:      200,
			Unit:          "g",
			ResolvedGrams: 200,
			Confidence:    ConfidenceExact,
			Ingredient:    paneer,
		},
		{
			IngredientID:  &gheeID,
			DisplayName:   "Desi Ghee",
			Quantity:      1,
			Unit:          "tbsp",
			ResolvedGrams: 14,
			Confidence:    ConfidenceExact,
			Ingredient:    ghee,
		},
		{
			DisplayName:   "Chaat Masala",
			Quantity:      1,
			Unit:          "to taste",
			ResolvedGrams: 0,
			Confidence:    ConfidenceNeedsReview,
		},
	}

	summary, err := CalculateRecipeSummary(items, 2)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	// Paneer: 350 kcal, 44g P, ₹104 | Ghee: 126 kcal, 14g F, ₹9.52 -> Total: 476 kcal, ₹113.52
	if summary.TotalMacros.Kcal != 476 {
		t.Errorf("total kcal = %v, want 476", summary.TotalMacros.Kcal)
	}
	if summary.PerServingMacros.ProteinG != 22 {
		t.Errorf("per-serving protein = %v, want 22", summary.PerServingMacros.ProteinG)
	}
	if summary.TotalCostINR != 113.52 {
		t.Errorf("total cost = %v, want 113.52", summary.TotalCostINR)
	}
	if summary.CostPerServingINR != 56.76 {
		t.Errorf("cost per serving = %v, want 56.76", summary.CostPerServingINR)
	}
	if summary.NeedsReviewCount != 1 {
		t.Errorf("needs_review_count = %d, want 1", summary.NeedsReviewCount)
	}

	scaled, err := ScaleIngredients(items, 2, 5)
	if err != nil {
		t.Fatalf("scale failed: %v", err)
	}
	if scaled[0].Quantity != 500 || scaled[0].ResolvedGrams != 500 {
		t.Errorf("scaled paneer = %+v, want 500g", scaled[0])
	}
	if scaled[1].Quantity != 2.5 || scaled[1].ResolvedGrams != 35 {
		t.Errorf("scaled ghee = %+v, want 2.5 tbsp / 35g", scaled[1])
	}
}
