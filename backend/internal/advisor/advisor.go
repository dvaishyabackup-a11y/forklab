package advisor

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/forklab/backend/internal/domain"
	"github.com/google/uuid"
)

const (
	GoalBalanced      = "balanced"
	GoalHigherProtein = "higher_protein"
	GoalLowerCalorie  = "lower_calorie"
)

// ReplacementItem represents one ingredient line in a swap option (supports 1-to-many swaps like paneer + milk blend).
type ReplacementItem struct {
	IngredientID  *uuid.UUID `json:"ingredient_id,omitempty"`
	DisplayName   string     `json:"display_name"`
	Quantity      float64    `json:"quantity"`
	Unit          string     `json:"unit"`
	ResolvedGrams float64    `json:"resolved_grams"`
}

// SwapOption is a single user-selectable alternative for one ingredient, with deterministic per-serving impact.
type SwapOption struct {
	ID                     string            `json:"id"`
	Label                  string            `json:"label"`
	Reason                 string            `json:"reason"`
	TechniqueTip           string            `json:"technique_tip"`
	Replacements           []ReplacementItem `json:"replacements"`
	DeltaKcalPerServing    float64           `json:"delta_kcal_per_serving"`
	DeltaProteinPerServing float64           `json:"delta_protein_per_serving"`
	DeltaCarbsPerServing   float64           `json:"delta_carbs_per_serving"`
	DeltaFatPerServing     float64           `json:"delta_fat_per_serving"`
	DeltaCostPerServingINR float64           `json:"delta_cost_per_serving_inr"`
}

// IngredientSuggestion groups all selectable healthier alternatives for one ingredient in a recipe version.
type IngredientSuggestion struct {
	SourceSortOrder     int          `json:"source_sort_order"`
	OriginalDisplayName string       `json:"original_display_name"`
	OriginalQuantity    float64      `json:"original_quantity"`
	OriginalUnit        string       `json:"original_unit"`
	OriginalGrams       float64      `json:"original_grams"`
	Options             []SwapOption `json:"options"`
}

// TweakProposal is returned by POST /api/v1/versions/{id}/suggest-tweaks.
type TweakProposal struct {
	VersionID           string                 `json:"version_id"`
	VersionLabel        string                 `json:"version_label"`
	Goal                string                 `json:"goal"`
	Source              string                 `json:"source"` // "gemini" | "culinary_engine"
	SuggestedBranchName string                 `json:"suggested_branch_name"`
	Suggestions         []IngredientSuggestion `json:"suggestions"`
}

// SuggestHealthierTweaks generates selectable, taste-preserving healthier swap alternatives
// for a recipe version. Uses Gemini Flash when geminiAPIKey is configured, with a curated
// culinary-science fallback engine. All macro & INR deltas are computed deterministically in Go.
func SuggestHealthierTweaks(
	ctx context.Context,
	ver domain.RecipeVersion,
	library []domain.Ingredient,
	goal string,
	geminiAPIKey string,
) TweakProposal {
	normGoal := normalizeGoal(goal)
	servings := ver.Servings
	if servings <= 0 {
		servings = 1
	}

	idx := buildLibraryIndex(library)

	// Try Gemini Flash first when API key is configured.
	if strings.TrimSpace(geminiAPIKey) != "" {
		if aiSuggestions, err := suggestWithGemini(ctx, ver, library, normGoal, geminiAPIKey); err == nil && len(aiSuggestions) > 0 {
			hydrated := hydrateAndScore(ver, aiSuggestions, idx, servings)
			if len(hydrated) > 0 {
				return TweakProposal{
					VersionID:           ver.ID.String(),
					VersionLabel:        ver.VersionLabel,
					Goal:                normGoal,
					Source:              "gemini",
					SuggestedBranchName: branchNameForGoal(normGoal),
					Suggestions:         hydrated,
				}
			}
		}
	}

	// Deterministic culinary-science fallback (always works offline / free tier).
	suggestions := suggestCulinaryRules(ver, idx, normGoal, servings)
	return TweakProposal{
		VersionID:           ver.ID.String(),
		VersionLabel:        ver.VersionLabel,
		Goal:                normGoal,
		Source:              "culinary_engine",
		SuggestedBranchName: branchNameForGoal(normGoal),
		Suggestions:         suggestions,
	}
}

func normalizeGoal(goal string) string {
	switch strings.ToLower(strings.TrimSpace(goal)) {
	case GoalHigherProtein, "high-protein", "protein":
		return GoalHigherProtein
	case GoalLowerCalorie, "low-calorie", "cut", "fat-loss":
		return GoalLowerCalorie
	default:
		return GoalBalanced
	}
}

func branchNameForGoal(goal string) string {
	switch goal {
	case GoalHigherProtein:
		return "high-protein"
	case GoalLowerCalorie:
		return "lighter-cut"
	default:
		return "healthier"
	}
}

type libraryIndex struct {
	byID   map[uuid.UUID]domain.Ingredient
	byName map[string]domain.Ingredient
	all    []domain.Ingredient
}

func buildLibraryIndex(library []domain.Ingredient) libraryIndex {
	idx := libraryIndex{
		byID:   make(map[uuid.UUID]domain.Ingredient, len(library)),
		byName: make(map[string]domain.Ingredient, len(library)*2),
		all:    library,
	}
	for _, ing := range library {
		idx.byID[ing.ID] = ing
		idx.byName[strings.ToLower(strings.TrimSpace(ing.Name))] = ing
		for _, alias := range ing.Aliases {
			idx.byName[strings.ToLower(strings.TrimSpace(alias))] = ing
		}
	}
	return idx
}

func (idx libraryIndex) find(keywords ...string) *domain.Ingredient {
	for _, kw := range keywords {
		k := strings.ToLower(strings.TrimSpace(kw))
		if found, ok := idx.byName[k]; ok {
			cp := found
			return &cp
		}
	}
	for _, kw := range keywords {
		k := strings.ToLower(strings.TrimSpace(kw))
		for _, ing := range idx.all {
			if strings.Contains(strings.ToLower(ing.Name), k) {
				cp := ing
				return &cp
			}
		}
	}
	return nil
}

func (idx libraryIndex) resolveOriginal(vi domain.VersionIngredient) *domain.Ingredient {
	if vi.Ingredient != nil {
		return vi.Ingredient
	}
	if vi.IngredientID != nil {
		if found, ok := idx.byID[*vi.IngredientID]; ok {
			cp := found
			return &cp
		}
	}
	return idx.find(vi.DisplayName)
}

func suggestCulinaryRules(ver domain.RecipeVersion, idx libraryIndex, goal string, servings float64) []IngredientSuggestion {
	var out []IngredientSuggestion

	for _, vi := range ver.Ingredients {
		origIng := idx.resolveOriginal(vi)
		grams := vi.ResolvedGrams
		if grams <= 0 && origIng != nil {
			g, _, _ := domain.ResolveGrams(vi.Quantity, vi.Unit, origIng)
			grams = g
		}
		if grams <= 0 {
			continue
		}

		lower := strings.ToLower(vi.DisplayName)
		if origIng != nil {
			lower += " " + strings.ToLower(origIng.Name)
		}

		var options []SwapOption

		switch {
		// 1. Heavy Cream / Fresh Cream / Malai -> Hung Curd OR Low-Fat Paneer + Milk Blend
		case containsAny(lower, "heavy cream", "fresh cream", "amul cream", "malai"):
			if hungCurd := idx.find("hung curd", "greek yogurt"); hungCurd != nil {
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-hungcurd", vi.SortOrder),
					"Hung Curd / Greek Yogurt",
					"Replaces saturated cream fat with thick protein-rich curd while keeping velvety body.",
					"Turn flame off and whisk hung curd in slowly (tempered with 1 tbsp warm gravy) so it stays silky without curdling.",
					origIng, grams,
					[]replacementSpec{{ing: hungCurd, qty: round1(grams), unit: "g"}},
					servings,
				))
			}
			lowPaneer := idx.find("low-fat paneer", "low fat paneer")
			milk := idx.find("whole milk", "milk")
			if lowPaneer != nil && milk != nil {
				pQty := round1(grams * 0.65)
				mQty := round1(grams * 0.45)
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-paneermilk", vi.SortOrder),
					"Low-Fat Paneer + Milk Blend",
					"Neutral, zero-tang restaurant-style creamy base packed with extra protein.",
					fmt.Sprintf("Blend %vg low-fat paneer with %vml warm milk until completely smooth, then stir in during the final 2 minutes.", pQty, mQty),
					origIng, grams,
					[]replacementSpec{
						{ing: lowPaneer, qty: pQty, unit: "g"},
						{ing: milk, qty: mQty, unit: "ml"},
					},
					servings,
				))
			}

		// 2. Full-Fat Paneer -> Low-Fat Paneer OR Firm Tofu
		case strings.Contains(lower, "paneer") && !strings.Contains(lower, "low-fat") && !strings.Contains(lower, "low fat"):
			boost := 1.0
			if goal == GoalHigherProtein {
				boost = 1.2
			}
			if lowPaneer := idx.find("low-fat paneer", "low fat paneer"); lowPaneer != nil {
				newQty := round1(grams * boost)
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-lowfatpaneer", vi.SortOrder),
					"Low-Fat Paneer",
					"Cuts fat by ~60% while boosting protein per bite with the same familiar paneer texture.",
					"Soak low-fat paneer cubes in warm lightly salted water for 5 minutes before folding into the gravy so they stay soft and juicy.",
					origIng, grams,
					[]replacementSpec{{ing: lowPaneer, qty: newQty, unit: "g"}},
					servings,
				))
			}
			if tofu := idx.find("firm tofu", "tofu"); tofu != nil {
				newQty := round1(grams * boost)
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-tofu", vi.SortOrder),
					"Firm Tofu (Pan-Seared)",
					"Lighter calories and dairy-free protein that soaks up masala deeply.",
					"Press tofu dry in a kitchen towel and pan-sear with a pinch of turmeric and chaat masala before adding so it mimics grilled paneer.",
					origIng, grams,
					[]replacementSpec{{ing: tofu, qty: newQty, unit: "g"}},
					servings,
				))
			}

		// 3. Butter / Ghee (when > 10g) -> Halve Fat OR Half Olive Oil
		case containsAny(lower, "butter", "ghee") && grams >= 10:
			halfQty := round2(vi.Quantity * 0.5)
			if halfQty <= 0 {
				halfQty = 0.5
			}
			if origIng != nil {
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-halvefat", vi.SortOrder),
					fmt.Sprintf("Halve to %v %s", halfQty, vi.Unit),
					"Cuts pure fat calories in half while keeping the exact same signature butter/ghee aroma.",
					"Saute onions with a 2 tbsp splash of water as they stick, and reserve half the ghee/butter to swirl in right at the finish for maximum aroma.",
					origIng, grams,
					[]replacementSpec{{ing: origIng, qty: halfQty, unit: vi.Unit}},
					servings,
				))
			}
			if oliveOil := idx.find("extra virgin olive oil", "olive oil"); oliveOil != nil {
				oilGrams := round1(grams * 0.55)
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-oliveoil", vi.SortOrder),
					"Lighter Olive Oil Swap",
					"Replaces saturated fat with heart-healthy monounsaturated fats at fewer total calories.",
					"Use olive oil for the base saute and finish with a pinch of roasted kasuri methi to keep a rich dhaba finish.",
					origIng, grams,
					[]replacementSpec{{ing: oliveOil, qty: oilGrams, unit: "g"}},
					servings,
				))
			}

		// 4. Chicken Thigh -> Chicken Breast
		case strings.Contains(lower, "chicken thigh"):
			if breast := idx.find("chicken breast"); breast != nil {
				boost := 1.0
				if goal == GoalHigherProtein {
					boost = 1.15
				}
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-breast", vi.SortOrder),
					"Chicken Breast (Velveted)",
					"Cuts fat by ~64% and increases lean protein per serving.",
					"Marinate chicken breast pieces with 1 tbsp dahi + pinch of baking soda or salt for 15 mins and cook just until tender so it stays as juicy as thigh.",
					origIng, grams,
					[]replacementSpec{{ing: breast, qty: round1(grams * boost), unit: "g"}},
					servings,
				))
			}

		// 5. Whole Eggs (>= 100g / 2+ eggs) -> Hybrid Whole Eggs + Egg Whites
		case containsAny(lower, "whole egg", "egg") && !strings.Contains(lower, "white") && grams >= 100:
			eggWhite := idx.find("egg white")
			if origIng != nil && eggWhite != nil {
				wholeCount := math.Max(1, math.Floor((grams/50.0)/2))
				whiteCount := math.Max(2, math.Round((grams/50.0)-wholeCount)+1)
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-eggmix", vi.SortOrder),
					fmt.Sprintf("%v Whole + %v Egg Whites", wholeCount, whiteCount),
					"Keeps golden yolk richness and flavor while slashing fat and raising total protein.",
					"Whisk the whole eggs and whites together vigorously with a splash of milk so the scramble/omelette stays fluffy and rich.",
					origIng, grams,
					[]replacementSpec{
						{ing: origIng, qty: wholeCount, unit: "piece"},
						{ing: eggWhite, qty: whiteCount, unit: "piece"},
					},
					servings,
				))
			}

		// 6. Regular Curd / Dahi -> Hung Curd / Greek Yogurt
		case containsAny(lower, "curd / dahi", "dahi", "plain yogurt") && !strings.Contains(lower, "hung") && !strings.Contains(lower, "greek"):
			if hung := idx.find("hung curd", "greek yogurt"); hung != nil {
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-greekcurd", vi.SortOrder),
					"Hung Curd / Greek Yogurt",
					"Nearly 3x the protein with a thicker, creamier restaurant-grade mouthfeel.",
					"Loosen hung curd with 1–2 tbsp water if needed to match your original gravy consistency.",
					origIng, grams,
					[]replacementSpec{{ing: hung, qty: round1(grams), unit: "g"}},
					servings,
				))
			}

		// 7. Cheese -> Half Cheese + Hung Curd Creamy Mix
		case containsAny(lower, "cheddar", "mozzarella", "cheese"):
			if origIng != nil {
				hung := idx.find("hung curd", "greek yogurt")
				specs := []replacementSpec{{ing: origIng, qty: round1(grams * 0.5), unit: "g"}}
				if hung != nil {
					specs = append(specs, replacementSpec{ing: hung, qty: round1(grams * 0.6), unit: "g"})
				}
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-lightcheese", vi.SortOrder),
					"50% Cheese + Hung Curd Blend",
					"Preserves the tangy melted cheese hit while cutting heavy fat and adding protein.",
					"Fold hung curd into the warm sauce off-heat for body, then melt the remaining cheese right on top so every bite still tastes cheesy.",
					origIng, grams,
					specs,
					servings,
				))
			}

		// 8. Basmati Rice / Pasta -> 70% Grain + 30% Soya Chunks Protein Boost
		case containsAny(lower, "basmati rice", "pasta"):
			soya := idx.find("soya chunks")
			if origIng != nil && soya != nil && grams >= 80 {
				grainQty := round1(grams * 0.72)
				soyaQty := round1(grams * 0.28)
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-soyaboost", vi.SortOrder),
					"70% Grain + 30% Soya Chunks Boost",
					"Adds substantial plant protein and fiber while keeping the dish hearty and filling.",
					"Boil soya chunks in salted water, squeeze completely dry, and pan-toast in spices before folding into the rice/pasta.",
					origIng, grams,
					[]replacementSpec{
						{ing: origIng, qty: grainQty, unit: "g"},
						{ing: soya, qty: soyaQty, unit: "g"},
					},
					servings,
				))
			}

		// 9. Honey / Jaggery -> Cut by 40% with warm spice aroma trick
		case containsAny(lower, "honey", "jaggery"):
			if origIng != nil && grams >= 12 {
				cutQty := round2(vi.Quantity * 0.6)
				options = append(options, buildOption(
					fmt.Sprintf("opt-%d-cutsweet", vi.SortOrder),
					fmt.Sprintf("Trim Sweetener to %v %s", cutQty, vi.Unit),
					"Reduces added sugars by 40% without losing perceived sweetness.",
					"Add a tiny pinch of green cardamom or cinnamon—sweet aromatics amplify sweetness on the palate with zero extra calories.",
					origIng, grams,
					[]replacementSpec{{ing: origIng, qty: cutQty, unit: vi.Unit}},
					servings,
				))
			}
		}

		if len(options) > 0 {
			out = append(out, IngredientSuggestion{
				SourceSortOrder:     vi.SortOrder,
				OriginalDisplayName: vi.DisplayName,
				OriginalQuantity:    vi.Quantity,
				OriginalUnit:        vi.Unit,
				OriginalGrams:       round2(grams),
				Options:             options,
			})
		}
	}

	return out
}

type replacementSpec struct {
	ing  *domain.Ingredient
	qty  float64
	unit string
}

func buildOption(
	id, label, reason, tip string,
	origIng *domain.Ingredient,
	origGrams float64,
	specs []replacementSpec,
	servings float64,
) SwapOption {
	origKcal, origP, origC, origF, origCost := calcSingle(origIng, origGrams)

	var newKcal, newP, newC, newF, newCost float64
	repls := make([]ReplacementItem, 0, len(specs))
	for _, sp := range specs {
		g, _, _ := domain.ResolveGrams(sp.qty, sp.unit, sp.ing)
		k, p, c, f, cost := calcSingle(sp.ing, g)
		newKcal += k
		newP += p
		newC += c
		newF += f
		newCost += cost

		var idPtr *uuid.UUID
		name := ""
		if sp.ing != nil {
			cid := sp.ing.ID
			idPtr = &cid
			name = sp.ing.Name
		}
		repls = append(repls, ReplacementItem{
			IngredientID:  idPtr,
			DisplayName:   name,
			Quantity:      sp.qty,
			Unit:          domain.NormalizeUnit(sp.unit),
			ResolvedGrams: round2(g),
		})
	}

	return SwapOption{
		ID:                     id,
		Label:                  label,
		Reason:                 reason,
		TechniqueTip:           tip,
		Replacements:           repls,
		DeltaKcalPerServing:    round2((newKcal - origKcal) / servings),
		DeltaProteinPerServing: round2((newP - origP) / servings),
		DeltaCarbsPerServing:   round2((newC - origC) / servings),
		DeltaFatPerServing:     round2((newF - origF) / servings),
		DeltaCostPerServingINR: round2((newCost - origCost) / servings),
	}
}

func calcSingle(ing *domain.Ingredient, grams float64) (kcal, p, c, f, cost float64) {
	if ing == nil || grams <= 0 {
		return 0, 0, 0, 0, 0
	}
	f100 := grams / 100.0
	return ing.KcalPer100g * f100,
		ing.ProteinPer100 * f100,
		ing.CarbsPer100 * f100,
		ing.FatPer100 * f100,
		(grams / 1000.0) * ing.PricePerKgINR
}

// aiRawSuggestion matches Gemini Flash's JSON schema before Go deterministically computes nutrition deltas.
type aiRawSuggestion struct {
	SourceSortOrder int `json:"source_sort_order"`
	Options         []struct {
		Label        string `json:"label"`
		Reason       string `json:"reason"`
		TechniqueTip string `json:"technique_tip"`
		Replacements []struct {
			IngredientName string  `json:"ingredient_name"`
			Quantity       float64 `json:"quantity"`
			Unit           string  `json:"unit"`
		} `json:"replacements"`
	} `json:"options"`
}

func suggestWithGemini(
	ctx context.Context,
	ver domain.RecipeVersion,
	library []domain.Ingredient,
	goal string,
	apiKey string,
) ([]aiRawSuggestion, error) {
	var ingLines []string
	for _, vi := range ver.Ingredients {
		ingLines = append(ingLines, fmt.Sprintf("%d. %s — %v %s (%vg)", vi.SortOrder, vi.DisplayName, vi.Quantity, vi.Unit, vi.ResolvedGrams))
	}
	var libNames []string
	for _, l := range library {
		libNames = append(libNames, l.Name)
	}

	prompt := fmt.Sprintf(`You are an expert Indian & global culinary chef and nutritionist.
Given this recipe (goal: %s), suggest 1 to 2 taste-preserving healthier swap alternatives for each rich or improvable ingredient (e.g., cream -> hung curd OR low-fat paneer + milk blend; full-fat paneer -> low-fat paneer; excess butter/ghee -> half fat + technique).
Use ONLY ingredient names from this canonical library list for replacements: %s

Recipe ingredients:
%s

Return ONLY valid JSON:
{
  "suggestions": [
    {
      "source_sort_order": 2,
      "options": [
        {
          "label": "Hung Curd / Greek Yogurt",
          "reason": "Keeps velvety richness with 3x protein and less saturated fat",
          "technique_tip": "Whisk in off-heat so it doesn't curdle",
          "replacements": [{"ingredient_name": "Hung Curd / Greek Yogurt", "quantity": 100, "unit": "g"}]
        }
      ]
    }
  ]
}`, goal, strings.Join(libNames, ", "), strings.Join(ingLines, "\n"))

	payload := map[string]any{
		"contents": []map[string]any{
			{"parts": []map[string]string{{"text": prompt}}},
		},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"temperature":      0.25,
		},
	}
	rawBody, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	endpoint := "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" + apiKey
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(rawBody))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := (&http.Client{Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return nil, fmt.Errorf("gemini status %d: %s", resp.StatusCode, string(b))
	}

	var apiResp struct {
		Candidates []struct {
			Content struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&apiResp); err != nil {
		return nil, err
	}
	if len(apiResp.Candidates) == 0 || len(apiResp.Candidates[0].Content.Parts) == 0 {
		return nil, fmt.Errorf("empty gemini response")
	}

	var parsed struct {
		Suggestions []aiRawSuggestion `json:"suggestions"`
	}
	if err := json.Unmarshal([]byte(apiResp.Candidates[0].Content.Parts[0].Text), &parsed); err != nil {
		return nil, err
	}
	return parsed.Suggestions, nil
}

func hydrateAndScore(ver domain.RecipeVersion, raw []aiRawSuggestion, idx libraryIndex, servings float64) []IngredientSuggestion {
	byOrder := make(map[int]domain.VersionIngredient, len(ver.Ingredients))
	for _, vi := range ver.Ingredients {
		byOrder[vi.SortOrder] = vi
	}

	var out []IngredientSuggestion
	for _, r := range raw {
		vi, ok := byOrder[r.SourceSortOrder]
		if !ok {
			continue
		}
		origIng := idx.resolveOriginal(vi)
		var opts []SwapOption
		for i, o := range r.Options {
			var specs []replacementSpec
			for _, rep := range o.Replacements {
				matched := idx.find(rep.IngredientName)
				if matched == nil || rep.Quantity <= 0 {
					continue
				}
				specs = append(specs, replacementSpec{ing: matched, qty: rep.Quantity, unit: rep.Unit})
			}
			if len(specs) == 0 {
				continue
			}
			opts = append(opts, buildOption(
				fmt.Sprintf("ai-%d-%d", vi.SortOrder, i+1),
				o.Label, o.Reason, o.TechniqueTip,
				origIng, vi.ResolvedGrams, specs, servings,
			))
		}
		if len(opts) > 0 {
			out = append(out, IngredientSuggestion{
				SourceSortOrder:     vi.SortOrder,
				OriginalDisplayName: vi.DisplayName,
				OriginalQuantity:    vi.Quantity,
				OriginalUnit:        vi.Unit,
				OriginalGrams:       vi.ResolvedGrams,
				Options:             opts,
			})
		}
	}
	return out
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
