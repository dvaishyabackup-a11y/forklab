package advisor

import (
	"context"
	"testing"

	"github.com/forklab/backend/internal/domain"
	"github.com/google/uuid"
)

func TestSuggestHealthierTweaksMultiOptionCreamAndPaneer(t *testing.T) {
	fullPaneer := domain.Ingredient{
		ID: uuid.New(), Name: "Paneer (Full Fat)", Aliases: []string{"paneer"},
		KcalPer100g: 265, ProteinPer100: 18.3, CarbsPer100: 1.2, FatPer100: 20.8, PricePerKgINR: 440,
	}
	lowPaneer := domain.Ingredient{
		ID: uuid.New(), Name: "Low-Fat Paneer", Aliases: []string{"low fat paneer"},
		KcalPer100g: 175, ProteinPer100: 22.0, CarbsPer100: 2.5, FatPer100: 8.5, PricePerKgINR: 520,
	}
	cream := domain.Ingredient{
		ID: uuid.New(), Name: "Heavy Cream / Fresh Cream", Aliases: []string{"fresh cream", "heavy cream"},
		KcalPer100g: 250, ProteinPer100: 2.1, CarbsPer100: 3.2, FatPer100: 25.0, PricePerKgINR: 280,
	}
	hungCurd := domain.Ingredient{
		ID: uuid.New(), Name: "Hung Curd / Greek Yogurt", Aliases: []string{"hung curd", "greek yogurt"},
		KcalPer100g: 97, ProteinPer100: 9.5, CarbsPer100: 3.6, FatPer100: 5.0, PricePerKgINR: 260,
	}
	milk := domain.Ingredient{
		ID: uuid.New(), Name: "Whole Milk", Aliases: []string{"milk"},
		KcalPer100g: 66, ProteinPer100: 3.3, CarbsPer100: 4.8, FatPer100: 3.8, PricePerKgINR: 68,
		UnitGrams: map[string]float64{"ml": 1},
	}
	ghee := domain.Ingredient{
		ID: uuid.New(), Name: "Desi Ghee", Aliases: []string{"ghee"},
		KcalPer100g: 900, FatPer100: 100, PricePerKgINR: 680,
		UnitGrams: map[string]float64{"tbsp": 14},
	}

	library := []domain.Ingredient{fullPaneer, lowPaneer, cream, hungCurd, milk, ghee}

	ver := domain.RecipeVersion{
		ID:           uuid.New(),
		VersionLabel: "v1.0",
		Servings:     2,
		Ingredients: []domain.VersionIngredient{
			{SortOrder: 1, IngredientID: &fullPaneer.ID, DisplayName: fullPaneer.Name, Quantity: 200, Unit: "g", ResolvedGrams: 200},
			{SortOrder: 2, IngredientID: &cream.ID, DisplayName: cream.Name, Quantity: 100, Unit: "g", ResolvedGrams: 100},
			{SortOrder: 3, IngredientID: &ghee.ID, DisplayName: ghee.Name, Quantity: 2, Unit: "tbsp", ResolvedGrams: 28},
		},
	}

	proposal := SuggestHealthierTweaks(context.Background(), ver, library, GoalHigherProtein, "")

	if proposal.Source != "culinary_engine" {
		t.Fatalf("source = %q, want culinary_engine", proposal.Source)
	}
	if proposal.SuggestedBranchName != "high-protein" {
		t.Errorf("branch = %q, want high-protein", proposal.SuggestedBranchName)
	}
	if len(proposal.Suggestions) != 3 {
		t.Fatalf("expected 3 tweakable ingredients, got %d", len(proposal.Suggestions))
	}

	// Verify Heavy Cream offers BOTH selectable alternatives: Hung Curd AND Low-Fat Paneer + Milk Blend
	creamSug := proposal.Suggestions[1]
	if len(creamSug.Options) != 2 {
		t.Fatalf("expected 2 selectable options for Heavy Cream, got %d", len(creamSug.Options))
	}
	if creamSug.Options[0].DeltaKcalPerServing >= 0 || creamSug.Options[0].DeltaProteinPerServing <= 0 {
		t.Errorf("hung curd option should lower kcal & raise protein: %+v", creamSug.Options[0])
	}
	if len(creamSug.Options[1].Replacements) != 2 {
		t.Errorf("paneer+milk blend option should have 2 replacement items, got %d", len(creamSug.Options[1].Replacements))
	}
	if creamSug.Options[1].DeltaProteinPerServing <= 0 {
		t.Errorf("paneer+milk blend should increase protein: %+v", creamSug.Options[1])
	}
}
