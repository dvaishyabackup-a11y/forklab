package domain

import (
	"math"
	"sort"
	"strings"
)

const (
	DiffAdded     = "added"
	DiffRemoved   = "removed"
	DiffModified  = "modified"
	DiffUnchanged = "unchanged"
)

// MetricDelta captures before, after, absolute delta, and percentage change.
type MetricDelta struct {
	From      float64 `json:"from"`
	To        float64 `json:"to"`
	Delta     float64 `json:"delta"`
	PercentCh float64 `json:"percent_change"`
}

// MacroDiff summarizes per-serving nutritional and cost impact between two versions.
type MacroDiff struct {
	Kcal     MetricDelta `json:"kcal"`
	ProteinG MetricDelta `json:"protein_g"`
	CarbsG   MetricDelta `json:"carbs_g"`
	FatG     MetricDelta `json:"fat_g"`
	FiberG   MetricDelta `json:"fiber_g"`
	CostINR  MetricDelta `json:"cost_inr"`
}

// IngredientDiff represents a Git-style line diff for a single ingredient.
type IngredientDiff struct {
	Status       string  `json:"status"` // added | removed | modified | unchanged
	DisplayName  string  `json:"display_name"`
	FromQuantity float64 `json:"from_quantity,omitempty"`
	FromUnit     string  `json:"from_unit,omitempty"`
	FromGrams    float64 `json:"from_grams,omitempty"`
	ToQuantity   float64 `json:"to_quantity,omitempty"`
	ToUnit       string  `json:"to_unit,omitempty"`
	ToGrams      float64 `json:"to_grams,omitempty"`
	DeltaGrams   float64 `json:"delta_grams"`
}

// StepDiff represents a step-level diff between two recipe versions.
type StepDiff struct {
	Status          string `json:"status"` // added | removed | modified | unchanged
	Order           int    `json:"order"`
	FromInstruction string `json:"from_instruction,omitempty"`
	ToInstruction   string `json:"to_instruction,omitempty"`
}

// VersionDiff is the complete structured comparison between two recipe versions.
type VersionDiff struct {
	FromVersionID    string           `json:"from_version_id"`
	FromLabel        string           `json:"from_label"`
	ToVersionID      string           `json:"to_version_id"`
	ToLabel          string           `json:"to_label"`
	PerServingImpact MacroDiff        `json:"per_serving_impact"`
	Ingredients      []IngredientDiff `json:"ingredients"`
	Steps            []StepDiff       `json:"steps"`
}

// DiffVersions computes a deterministic Git-style diff between two RecipeVersions.
func DiffVersions(from, to RecipeVersion) VersionDiff {
	fromPer := ensurePerServing(from)
	toPer := ensurePerServing(to)

	fromCost := from.CostPerServing
	if fromCost == 0 && from.TotalCostINR > 0 && from.Servings > 0 {
		fromCost = round2(from.TotalCostINR / from.Servings)
	}
	toCost := to.CostPerServing
	if toCost == 0 && to.TotalCostINR > 0 && to.Servings > 0 {
		toCost = round2(to.TotalCostINR / to.Servings)
	}

	return VersionDiff{
		FromVersionID: from.ID.String(),
		FromLabel:     from.VersionLabel,
		ToVersionID:   to.ID.String(),
		ToLabel:       to.VersionLabel,
		PerServingImpact: MacroDiff{
			Kcal:     makeDelta(fromPer.Kcal, toPer.Kcal),
			ProteinG: makeDelta(fromPer.ProteinG, toPer.ProteinG),
			CarbsG:   makeDelta(fromPer.CarbsG, toPer.CarbsG),
			FatG:     makeDelta(fromPer.FatG, toPer.FatG),
			FiberG:   makeDelta(fromPer.FiberG, toPer.FiberG),
			CostINR:  makeDelta(fromCost, toCost),
		},
		Ingredients: diffIngredients(from.Ingredients, to.Ingredients),
		Steps:       diffSteps(from.Steps, to.Steps),
	}
}

func ingredientMatchKey(item VersionIngredient) string {
	if item.IngredientID != nil {
		return "id:" + item.IngredientID.String()
	}
	return "name:" + strings.ToLower(strings.TrimSpace(item.DisplayName))
}

func diffIngredients(fromList, toList []VersionIngredient) []IngredientDiff {
	fromMap := make(map[string]VersionIngredient, len(fromList))
	for _, item := range fromList {
		fromMap[ingredientMatchKey(item)] = item
	}

	toMap := make(map[string]VersionIngredient, len(toList))
	for _, item := range toList {
		toMap[ingredientMatchKey(item)] = item
	}

	seen := make(map[string]struct{}, len(fromMap)+len(toMap))
	var diffs []IngredientDiff

	// Preserve `to` ordering for added/modified/unchanged items.
	for _, toItem := range toList {
		key := ingredientMatchKey(toItem)
		seen[key] = struct{}{}

		fromItem, existed := fromMap[key]
		if !existed {
			diffs = append(diffs, IngredientDiff{
				Status:      DiffAdded,
				DisplayName: toItem.DisplayName,
				ToQuantity:  toItem.Quantity,
				ToUnit:      toItem.Unit,
				ToGrams:     toItem.ResolvedGrams,
				DeltaGrams:  round2(toItem.ResolvedGrams),
			})
			continue
		}

		deltaGrams := round2(toItem.ResolvedGrams - fromItem.ResolvedGrams)
		unitChanged := NormalizeUnit(fromItem.Unit) != NormalizeUnit(toItem.Unit)
		qtyChanged := math.Abs(toItem.Quantity-fromItem.Quantity) > 0.001

		status := DiffUnchanged
		if math.Abs(deltaGrams) > 0.01 || unitChanged || qtyChanged {
			status = DiffModified
		}

		diffs = append(diffs, IngredientDiff{
			Status:       status,
			DisplayName:  toItem.DisplayName,
			FromQuantity: fromItem.Quantity,
			FromUnit:     fromItem.Unit,
			FromGrams:    fromItem.ResolvedGrams,
			ToQuantity:   toItem.Quantity,
			ToUnit:       toItem.Unit,
			ToGrams:      toItem.ResolvedGrams,
			DeltaGrams:   deltaGrams,
		})
	}

	// Append removed items from `from` in stable order.
	var removed []IngredientDiff
	for _, fromItem := range fromList {
		key := ingredientMatchKey(fromItem)
		if _, ok := seen[key]; ok {
			continue
		}
		removed = append(removed, IngredientDiff{
			Status:       DiffRemoved,
			DisplayName:  fromItem.DisplayName,
			FromQuantity: fromItem.Quantity,
			FromUnit:     fromItem.Unit,
			FromGrams:    fromItem.ResolvedGrams,
			DeltaGrams:   round2(-fromItem.ResolvedGrams),
		})
	}
	sort.SliceStable(removed, func(i, j int) bool {
		return removed[i].DisplayName < removed[j].DisplayName
	})

	return append(diffs, removed...)
}

func diffSteps(fromSteps, toSteps []RecipeStep) []StepDiff {
	maxLen := len(fromSteps)
	if len(toSteps) > maxLen {
		maxLen = len(toSteps)
	}

	diffs := make([]StepDiff, 0, maxLen)
	for i := 0; i < maxLen; i++ {
		order := i + 1
		hasFrom := i < len(fromSteps)
		hasTo := i < len(toSteps)

		switch {
		case hasFrom && hasTo:
			fromText := strings.TrimSpace(fromSteps[i].Instruction)
			toText := strings.TrimSpace(toSteps[i].Instruction)
			status := DiffUnchanged
			if fromText != toText {
				status = DiffModified
			}
			diffs = append(diffs, StepDiff{
				Status:          status,
				Order:           order,
				FromInstruction: fromText,
				ToInstruction:   toText,
			})
		case hasTo:
			diffs = append(diffs, StepDiff{
				Status:        DiffAdded,
				Order:         order,
				ToInstruction: strings.TrimSpace(toSteps[i].Instruction),
			})
		case hasFrom:
			diffs = append(diffs, StepDiff{
				Status:          DiffRemoved,
				Order:           order,
				FromInstruction: strings.TrimSpace(fromSteps[i].Instruction),
			})
		}
	}
	return diffs
}

func ensurePerServing(v RecipeVersion) Macros {
	if v.PerServing.Kcal > 0 || v.PerServing.ProteinG > 0 || v.PerServing.CarbsG > 0 || v.PerServing.FatG > 0 {
		return v.PerServing
	}
	if v.Servings <= 0 {
		return v.TotalMacros
	}
	return roundMacros(Macros{
		Kcal:     v.TotalMacros.Kcal / v.Servings,
		ProteinG: v.TotalMacros.ProteinG / v.Servings,
		CarbsG:   v.TotalMacros.CarbsG / v.Servings,
		FatG:     v.TotalMacros.FatG / v.Servings,
		FiberG:   v.TotalMacros.FiberG / v.Servings,
	})
}

func makeDelta(fromVal, toVal float64) MetricDelta {
	delta := round2(toVal - fromVal)
	var pct float64
	if fromVal > 0 {
		pct = round2((delta / fromVal) * 100)
	}
	return MetricDelta{
		From:      round2(fromVal),
		To:        round2(toVal),
		Delta:     delta,
		PercentCh: pct,
	}
}
