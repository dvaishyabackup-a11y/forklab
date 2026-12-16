package domain

import (
	"testing"

	"github.com/google/uuid"
)

func TestDiffVersions(t *testing.T) {
	paneerID := uuid.New()
	creamID := uuid.New()
	hungCurdID := uuid.New()
	butterID := uuid.New()

	v1 := RecipeVersion{
		ID:             uuid.New(),
		VersionLabel:   "v1.0",
		Servings:       2,
		PerServing:     Macros{Kcal: 640, ProteinG: 20, CarbsG: 18, FatG: 52},
		CostPerServing: 140,
		Ingredients: []VersionIngredient{
			{IngredientID: &paneerID, DisplayName: "Paneer", Quantity: 150, Unit: "g", ResolvedGrams: 150},
			{IngredientID: &creamID, DisplayName: "Heavy Cream", Quantity: 100, Unit: "g", ResolvedGrams: 100},
			{IngredientID: &butterID, DisplayName: "Salted Butter", Quantity: 30, Unit: "g", ResolvedGrams: 30},
		},
		Steps: []RecipeStep{
			{Order: 1, Instruction: "Saute onion and tomato masala in butter."},
			{Order: 2, Instruction: "Stir in heavy cream and simmer 5 minutes."},
		},
	}

	v2 := RecipeVersion{
		ID:             uuid.New(),
		VersionLabel:   "v2.0-high-protein",
		Servings:       2,
		PerServing:     Macros{Kcal: 460, ProteinG: 36, CarbsG: 16, FatG: 24},
		CostPerServing: 115,
		Ingredients: []VersionIngredient{
			{IngredientID: &paneerID, DisplayName: "Paneer", Quantity: 250, Unit: "g", ResolvedGrams: 250},
			{IngredientID: &hungCurdID, DisplayName: "Hung Curd", Quantity: 100, Unit: "g", ResolvedGrams: 100},
			{IngredientID: &butterID, DisplayName: "Salted Butter", Quantity: 10, Unit: "g", ResolvedGrams: 10},
		},
		Steps: []RecipeStep{
			{Order: 1, Instruction: "Saute onion and tomato masala in butter."},
			{Order: 2, Instruction: "Turn off flame and whisk in hung curd."},
			{Order: 3, Instruction: "Finish with kasuri methi."},
		},
	}

	diff := DiffVersions(v1, v2)

	if diff.PerServingImpact.Kcal.Delta != -180 {
		t.Errorf("kcal delta = %v, want -180", diff.PerServingImpact.Kcal.Delta)
	}
	if diff.PerServingImpact.ProteinG.Delta != 16 {
		t.Errorf("protein delta = %v, want +16", diff.PerServingImpact.ProteinG.Delta)
	}
	if diff.PerServingImpact.CostINR.Delta != -25 {
		t.Errorf("cost delta = %v, want -25", diff.PerServingImpact.CostINR.Delta)
	}

	statuses := map[string]IngredientDiff{}
	for _, ing := range diff.Ingredients {
		statuses[ing.DisplayName] = ing
	}

	if statuses["Paneer"].Status != DiffModified || statuses["Paneer"].DeltaGrams != 100 {
		t.Errorf("Paneer diff = %+v, want modified +100g", statuses["Paneer"])
	}
	if statuses["Hung Curd"].Status != DiffAdded || statuses["Hung Curd"].DeltaGrams != 100 {
		t.Errorf("Hung Curd diff = %+v, want added +100g", statuses["Hung Curd"])
	}
	if statuses["Heavy Cream"].Status != DiffRemoved || statuses["Heavy Cream"].DeltaGrams != -100 {
		t.Errorf("Heavy Cream diff = %+v, want removed -100g", statuses["Heavy Cream"])
	}
	if statuses["Salted Butter"].Status != DiffModified || statuses["Salted Butter"].DeltaGrams != -20 {
		t.Errorf("Salted Butter diff = %+v, want modified -20g", statuses["Salted Butter"])
	}

	if len(diff.Steps) != 3 {
		t.Fatalf("len(steps) = %d, want 3", len(diff.Steps))
	}
	if diff.Steps[0].Status != DiffUnchanged || diff.Steps[1].Status != DiffModified || diff.Steps[2].Status != DiffAdded {
		t.Errorf("unexpected step diffs: %+v", diff.Steps)
	}
}
