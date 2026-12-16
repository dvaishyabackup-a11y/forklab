package importer

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/forklab/backend/internal/domain"
)

// ExtractRecipeFromMedia uses Gemini 2.0 Flash multimodal (image or audio) on the server
// so Friends Beta users can scan photos/screenshots or dictate recipes without their own API key.
func ExtractRecipeFromMedia(
	ctx context.Context,
	mediaKind string, // "image" | "audio"
	base64Data string,
	mimeType string,
	titleHint string,
	libraryNames []string,
	geminiAPIKey string,
) (ExtractedRecipe, error) {
	if strings.TrimSpace(geminiAPIKey) == "" {
		return ExtractedRecipe{}, fmt.Errorf("server GEMINI_API_KEY is not configured")
	}
	if strings.TrimSpace(base64Data) == "" {
		return ExtractedRecipe{}, fmt.Errorf("base64_data is required")
	}

	var roleDesc string
	if mediaKind == "audio" {
		roleDesc = `You are an expert Indian & global culinary chef listening to a home cook dictate a recipe aloud (may be English, Hindi, or Hinglish like "ek katori dahi, 250 gram paneer, do tamatar").`
		if mimeType == "" {
			mimeType = "audio/mp4"
		}
	} else {
		roleDesc = `You are a culinary recipe OCR & nutrition extractor reading a recipe photo, cookbook page, handwritten note, or Instagram Reel screenshot.`
		if mimeType == "" {
			mimeType = "image/jpeg"
		}
	}

	hintLine := ""
	if strings.TrimSpace(titleHint) != "" {
		hintLine = fmt.Sprintf("\nUser hint for dish name: %s", strings.TrimSpace(titleHint))
	}

	prompt := fmt.Sprintf(`%s
Extract the dish title, estimated servings (default 2), EVERY ingredient with quantity and standard unit (g, ml, tbsp, tsp, cup, katori, piece, scoop, or "to taste"), and ordered steps.
Prefer matching ingredient names to this canonical library where appropriate: %s%s

Return ONLY valid JSON:
{
  "title": "Dish Name",
  "description": "Short 1-line summary",
  "servings": 2,
  "ingredients": [{"name": "Low-Fat Paneer", "quantity": 250, "unit": "g", "raw_text": "250g paneer"}],
  "steps": [{"order": 1, "instruction": "Cooking step"}]
}`, roleDesc, strings.Join(libraryNames, ", "), hintLine)

	payload := map[string]any{
		"contents": []map[string]any{
			{
				"parts": []map[string]any{
					{"text": prompt},
					{
						"inlineData": map[string]string{
							"mimeType": mimeType,
							"data":     base64Data,
						},
					},
				},
			},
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

	endpoint := "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" + geminiAPIKey
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(rawBody))
	if err != nil {
		return ExtractedRecipe{}, err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := (&http.Client{Timeout: 35 * time.Second}).Do(req)
	if err != nil {
		return ExtractedRecipe{}, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return ExtractedRecipe{}, fmt.Errorf("gemini multimodal status %d: %s", resp.StatusCode, string(b))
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
		return ExtractedRecipe{}, fmt.Errorf("empty gemini multimodal response")
	}

	var recipe ExtractedRecipe
	if err := json.Unmarshal([]byte(apiResp.Candidates[0].Content.Parts[0].Text), &recipe); err != nil {
		return ExtractedRecipe{}, err
	}
	if recipe.Servings <= 0 {
		recipe.Servings = 2
	}
	if len(recipe.Steps) == 0 {
		recipe.Steps = []domain.RecipeStep{
			{Order: 1, Instruction: "Extracted via ForkLab AI — refine steps after cooking."},
		}
	}
	return recipe, nil
}
