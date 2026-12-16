package domain

import (
	"fmt"
	"math"
	"strings"
)

const (
	ConfidenceExact       = "exact"
	ConfidenceEstimated   = "estimated"
	ConfidenceNeedsReview = "needs_review"
)

// unitAliases normalizes common human-entered or Reel-extracted units.
var unitAliases = map[string]string{
	"g":           "g",
	"gm":          "g",
	"gms":         "g",
	"gram":        "g",
	"grams":       "g",
	"kg":          "kg",
	"kgs":         "kg",
	"kilogram":    "kg",
	"kilograms":   "kg",
	"mg":          "mg",
	"oz":          "oz",
	"ounce":       "oz",
	"ounces":      "oz",
	"lb":          "lb",
	"lbs":         "lb",
	"pound":       "lb",
	"pounds":      "lb",
	"ml":          "ml",
	"milliliter":  "ml",
	"milliliters": "ml",
	"l":           "l",
	"liter":       "l",
	"liters":      "l",
	"litre":       "l",
	"litres":      "l",
	"tbsp":        "tbsp",
	"tbsps":       "tbsp",
	"tablespoon":  "tbsp",
	"tablespoons": "tbsp",
	"tsp":         "tsp",
	"tsps":        "tsp",
	"teaspoon":    "tsp",
	"teaspoons":   "tsp",
	"cup":         "cup",
	"cups":        "cup",
	"katori":      "katori",
	"katoris":     "katori",
	"bowl":        "katori",
	"bowls":       "katori",
	"pc":          "piece",
	"pcs":         "piece",
	"piece":       "piece",
	"pieces":      "piece",
	"nos":         "piece",
	"no":          "piece",
	"clove":       "clove",
	"cloves":      "clove",
	"scoop":       "scoop",
	"scoops":      "scoop",
	"slice":       "slice",
	"slices":      "slice",
	"cube":        "cube",
	"cubes":       "cube",
	"bunch":       "bunch",
	"bunches":     "bunch",
	"inch":        "inch",
	"inches":      "inch",
	"egg":         "egg",
	"eggs":        "egg",
	"medium":      "medium",
	"small":       "small",
	"large":       "large",
	"pinch":       "pinch",
	"pinches":     "pinch",
	"dash":        "pinch",
	"glass":       "glass",
	"glasses":     "glass",
}

// directMassGrams maps exact weight units to grams.
var directMassGrams = map[string]float64{
	"g":  1.0,
	"kg": 1000.0,
	"mg": 0.001,
	"oz": 28.3495,
	"lb": 453.592,
}

// fallbackVolumeGrams provides water-equivalent estimates when an ingredient
// does not have a specific density override in unit_grams.
var fallbackVolumeGrams = map[string]float64{
	"ml":     1.0,
	"l":      1000.0,
	"tsp":    5.0,
	"tbsp":   15.0,
	"cup":    240.0,
	"katori": 150.0,
	"glass":  250.0,
	"pinch":  0.5,
}

// NormalizeUnit canonicalizes a culinary unit string (e.g., "Tablespoons" -> "tbsp").
func NormalizeUnit(unit string) string {
	clean := strings.ToLower(strings.TrimSpace(unit))
	clean = strings.TrimRight(clean, ".")
	if canonical, ok := unitAliases[clean]; ok {
		return canonical
	}
	return clean
}

// ResolveGrams converts (quantity, unit) into grams using:
// 1. Direct mass conversion (exact)
// 2. Ingredient-specific unit_grams overrides (exact)
// 3. Generic culinary volume fallbacks (estimated)
// 4. Unknown / vague measurements like "to taste" (0g, needs_review)
func ResolveGrams(quantity float64, unit string, ing *Ingredient) (float64, string, error) {
	if quantity < 0 {
		return 0, ConfidenceNeedsReview, fmt.Errorf("quantity must be non-negative, got %v", quantity)
	}
	if quantity == 0 {
		return 0, ConfidenceExact, nil
	}

	norm := NormalizeUnit(unit)

	if factor, ok := directMassGrams[norm]; ok {
		return round2(quantity * factor), ConfidenceExact, nil
	}

	if ing != nil && len(ing.UnitGrams) > 0 {
		if factor, ok := ing.UnitGrams[norm]; ok && factor > 0 {
			return round2(quantity * factor), ConfidenceExact, nil
		}
	}

	if factor, ok := fallbackVolumeGrams[norm]; ok {
		return round2(quantity * factor), ConfidenceEstimated, nil
	}

	return 0, ConfidenceNeedsReview, nil
}

// RecipeSummary holds aggregated macros, cost, and data quality metadata.
type RecipeSummary struct {
	Servings          float64 `json:"servings"`
	TotalMacros       Macros  `json:"total_macros"`
	PerServingMacros  Macros  `json:"per_serving_macros"`
	TotalCostINR      float64 `json:"total_cost_inr"`
	CostPerServingINR float64 `json:"cost_per_serving_inr"`
	NeedsReviewCount  int     `json:"needs_review_count"`
}

// CalculateRecipeSummary computes total and per-serving macros and INR cost
// from resolved ingredient lines.
func CalculateRecipeSummary(items []VersionIngredient, servings float64) (RecipeSummary, error) {
	if servings <= 0 {
		return RecipeSummary{}, fmt.Errorf("servings must be positive, got %v", servings)
	}

	var total Macros
	var totalCost float64
	needsReview := 0

	for _, item := range items {
		if item.Confidence == ConfidenceNeedsReview || item.Ingredient == nil {
			if item.Confidence == ConfidenceNeedsReview {
				needsReview++
			}
			continue
		}

		grams := item.ResolvedGrams
		if grams <= 0 {
			continue
		}

		factor100g := grams / 100.0
		total.Kcal += item.Ingredient.KcalPer100g * factor100g
		total.ProteinG += item.Ingredient.ProteinPer100 * factor100g
		total.CarbsG += item.Ingredient.CarbsPer100 * factor100g
		total.FatG += item.Ingredient.FatPer100 * factor100g
		total.FiberG += item.Ingredient.FiberPer100 * factor100g

		totalCost += (grams / 1000.0) * item.Ingredient.PricePerKgINR
	}

	total = roundMacros(total)
	perServing := roundMacros(Macros{
		Kcal:     total.Kcal / servings,
		ProteinG: total.ProteinG / servings,
		CarbsG:   total.CarbsG / servings,
		FatG:     total.FatG / servings,
		FiberG:   total.FiberG / servings,
	})

	return RecipeSummary{
		Servings:          round2(servings),
		TotalMacros:       total,
		PerServingMacros:  perServing,
		TotalCostINR:      round2(totalCost),
		CostPerServingINR: round2(totalCost / servings),
		NeedsReviewCount:  needsReview,
	}, nil
}

// ScaleIngredients returns a copy of ingredient items scaled from fromServings to toServings.
func ScaleIngredients(items []VersionIngredient, fromServings, toServings float64) ([]VersionIngredient, error) {
	if fromServings <= 0 || toServings <= 0 {
		return nil, fmt.Errorf("servings must be positive (from=%v, to=%v)", fromServings, toServings)
	}

	ratio := toServings / fromServings
	scaled := make([]VersionIngredient, len(items))
	for i, item := range items {
		copyItem := item
		copyItem.Quantity = round2(item.Quantity * ratio)
		copyItem.ResolvedGrams = round2(item.ResolvedGrams * ratio)
		scaled[i] = copyItem
	}
	return scaled, nil
}

func roundMacros(m Macros) Macros {
	return Macros{
		Kcal:     round2(m.Kcal),
		ProteinG: round2(m.ProteinG),
		CarbsG:   round2(m.CarbsG),
		FatG:     round2(m.FatG),
		FiberG:   round2(m.FiberG),
	}
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
