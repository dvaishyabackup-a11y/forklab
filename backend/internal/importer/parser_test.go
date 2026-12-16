package importer

import (
	"context"
	"testing"
)

func TestExtractRecipeHeuristic(t *testing.T) {
	caption := `High-Protein Street Style Paneer Tikka Bowl
Serves: 2

Ingredients:
- 250g low fat paneer
- 1 katori hung curd
- 1 tbsp desi ghee
- 2 medium onion
- 1.5 tsp ginger

Method:
1. Marinate paneer cubes in hung curd and spices for 20 minutes.
2. Pan-sear in ghee until charred at the edges.
3. Toss with sliced onions and serve hot.`

	recipe, err := ExtractRecipe(context.Background(), "https://instagram.com/reel/abc", caption, "", "")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if recipe.Title != "High-Protein Street Style Paneer Tikka Bowl" {
		t.Errorf("title = %q, want High-Protein Street Style Paneer Tikka Bowl", recipe.Title)
	}
	if recipe.Servings != 2 {
		t.Errorf("servings = %v, want 2", recipe.Servings)
	}
	if len(recipe.Ingredients) != 5 {
		t.Fatalf("len(ingredients) = %d, want 5: %+v", len(recipe.Ingredients), recipe.Ingredients)
	}
	if recipe.Ingredients[1].Unit != "katori" || recipe.Ingredients[1].Quantity != 1 {
		t.Errorf("ingredient[1] = %+v, want 1 katori", recipe.Ingredients[1])
	}
	if len(recipe.Steps) != 3 {
		t.Errorf("len(steps) = %d, want 3", len(recipe.Steps))
	}
}
