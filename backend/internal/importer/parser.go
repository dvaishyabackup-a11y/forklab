package importer

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/forklab/backend/internal/domain"
)

// ExtractedIngredient is a raw ingredient line extracted from a Reel caption or transcript.
type ExtractedIngredient struct {
	Name     string  `json:"name"`
	Quantity float64 `json:"quantity"`
	Unit     string  `json:"unit"`
	RawText  string  `json:"raw_text"`
}

// ExtractedRecipe is the structured recipe output from LLM or heuristic parsing.
type ExtractedRecipe struct {
	Title       string                `json:"title"`
	Description string                `json:"description"`
	Servings    float64               `json:"servings"`
	Ingredients []ExtractedIngredient `json:"ingredients"`
	Steps       []domain.RecipeStep   `json:"steps"`
}

// ExtractRecipe structures a Reel caption + transcript into a recipe.
// Uses Gemini Flash structured JSON when apiKey is set, with a deterministic Go parser fallback.
func ExtractRecipe(ctx context.Context, sourceURL, caption, transcript, geminiAPIKey string) (ExtractedRecipe, error) {
	combined := strings.TrimSpace(strings.Join([]string{caption, transcript}, "\n\n"))
	if combined == "" {
		return ExtractedRecipe{}, fmt.Errorf("no caption or transcript text available to extract")
	}

	if geminiAPIKey != "" {
		if parsed, err := extractWithGemini(ctx, combined, geminiAPIKey); err == nil && len(parsed.Ingredients) > 0 {
			return parsed, nil
		}
	}

	return parseHeuristic(sourceURL, combined), nil
}

// extractWithGemini calls Gemini Flash with JSON-only output for high-accuracy extraction.
func extractWithGemini(ctx context.Context, text, apiKey string) (ExtractedRecipe, error) {
	prompt := fmt.Sprintf(`Extract a structured cooking recipe from the following Instagram Reel caption/transcript.
Return ONLY valid JSON matching this schema:
{
  "title": "Dish Name",
  "description": "Short 1-line summary",
  "servings": 2,
  "ingredients": [{"name": "Low-Fat Paneer", "quantity": 200, "unit": "g", "raw_text": "200g paneer"}],
  "steps": [{"order": 1, "instruction": "Saute onions until golden"}]
}
Use standard units (g, ml, tbsp, tsp, cup, katori, piece, scoop) or "to taste" if unspecified.

Text:
%s`, text)

	payload := map[string]any{
		"contents": []map[string]any{
			{"parts": []map[string]string{{"text": prompt}}},
		},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"temperature":      0.1,
		},
	}

	rawBody, err := json.Marshal(payload)
	if err != nil {
		return ExtractedRecipe{}, err
	}

	endpoint := "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" + apiKey
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(rawBody))
	if err != nil {
		return ExtractedRecipe{}, err
	}
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 25 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return ExtractedRecipe{}, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return ExtractedRecipe{}, fmt.Errorf("gemini status %d: %s", resp.StatusCode, string(b))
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
		return ExtractedRecipe{}, err
	}
	if len(apiResp.Candidates) == 0 || len(apiResp.Candidates[0].Content.Parts) == 0 {
		return ExtractedRecipe{}, fmt.Errorf("empty gemini response")
	}

	var recipe ExtractedRecipe
	if err := json.Unmarshal([]byte(apiResp.Candidates[0].Content.Parts[0].Text), &recipe); err != nil {
		return ExtractedRecipe{}, err
	}
	if recipe.Servings <= 0 {
		recipe.Servings = 2
	}
	return recipe, nil
}

var (
	ingLineRegex  = regexp.MustCompile(`(?i)^(?:[-•*▪︎]+\s*|\d+[\.\)]\s+)?(\d+(?:\.\d+)?|\d+/\d+)\s*(kg|gms?|grams?|g|ml|l|litres?|liters?|tbsps?|tablespoons?|tsps?|teaspoons?|cups?|katoris?|bowls?|pcs?|pieces?|cloves?|scoops?|slices?|cubes?|eggs?|medium|small|large|pinch(?:es)?)\b\.?\s*(?:of\s+)?(.+)$`)
	stepLineRegex = regexp.MustCompile(`(?i)^(?:step\s*)?(\d+)[\.\)\-:]\s*(.+)$`)
	servingsRegex = regexp.MustCompile(`(?i)(?:serves|servings|portions?)\s*[:\-]?\s*(\d+(?:\.\d+)?)`)
)

// parseHeuristic extracts ingredients, steps, title, and servings deterministically
// so Reel imports work cleanly even without external LLM API keys.
func parseHeuristic(sourceURL, text string) ExtractedRecipe {
	lines := strings.Split(text, "\n")
	recipe := ExtractedRecipe{
		Title:    "Imported Reel Recipe",
		Servings: 2,
	}

	if m := servingsRegex.FindStringSubmatch(text); len(m) == 2 {
		if s, err := strconv.ParseFloat(m[1], 64); err == nil && s > 0 {
			recipe.Servings = s
		}
	}

	inSteps := false
	titleSet := false

	for _, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		lower := strings.ToLower(line)
		if strings.Contains(lower, "method") || strings.Contains(lower, "instructions") || strings.Contains(lower, "steps") || strings.Contains(lower, "directions") {
			inSteps = true
			continue
		}
		if strings.Contains(lower, "ingredients") {
			inSteps = false
			continue
		}

		if !inSteps {
			if m := ingLineRegex.FindStringSubmatch(line); len(m) == 4 {
				qty := parseNumberOrFraction(m[1])
				unit := domain.NormalizeUnit(m[2])
				name := strings.TrimSpace(strings.TrimLeft(m[3], "-–:"))
				if qty > 0 && name != "" {
					recipe.Ingredients = append(recipe.Ingredients, ExtractedIngredient{
						Name:     name,
						Quantity: qty,
						Unit:     unit,
						RawText:  line,
					})
					continue
				}
			}
		}

		if m := stepLineRegex.FindStringSubmatch(line); len(m) == 3 {
			inSteps = true
			recipe.Steps = append(recipe.Steps, domain.RecipeStep{
				Order:       len(recipe.Steps) + 1,
				Instruction: strings.TrimSpace(m[2]),
			})
			continue
		}

		if !titleSet && len(line) <= 90 {
			recipe.Title = strings.Trim(line, "*_# ")
			titleSet = true
			continue
		}

		if inSteps {
			cleanStep := strings.TrimSpace(strings.TrimLeft(line, "-•* "))
			if cleanStep != "" {
				recipe.Steps = append(recipe.Steps, domain.RecipeStep{
					Order:       len(recipe.Steps) + 1,
					Instruction: cleanStep,
				})
			}
		}
	}

	if len(recipe.Steps) == 0 {
		recipe.Steps = []domain.RecipeStep{
			{Order: 1, Instruction: "Review imported ingredients and add your cooking steps after first trial."},
		}
	}
	if recipe.Description == "" && sourceURL != "" {
		recipe.Description = "Imported from " + sourceURL
	}
	return recipe
}

func parseNumberOrFraction(s string) float64 {
	if strings.Contains(s, "/") {
		parts := strings.SplitN(s, "/", 2)
		num, err1 := strconv.ParseFloat(parts[0], 64)
		den, err2 := strconv.ParseFloat(parts[1], 64)
		if err1 == nil && err2 == nil && den != 0 {
			return num / den
		}
		return 0
	}
	v, _ := strconv.ParseFloat(s, 64)
	return v
}
