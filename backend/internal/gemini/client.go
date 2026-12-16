package gemini

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

const defaultBaseURL = "https://generativelanguage.googleapis.com/v1beta"

// PreferredModels lists active, lowest-latency free-tier multimodal Flash models in priority order.
var PreferredModels = []string{
	"gemini-2.5-flash-lite",
	"gemini-2.5-flash",
	"gemini-3-flash-preview",
}

var (
	modelCacheMu sync.RWMutex
	cachedModel  string
	baseURL      = defaultBaseURL
)

// Part represents a single Gemini content part (text or inlineData).
type Part map[string]any

// GenerateJSON invokes Gemini generateContent with automatic model fallback and
// live /v1beta/models discovery so deprecated or retired model IDs never break the app.
func GenerateJSON(ctx context.Context, apiKey string, parts []Part, timeout time.Duration) (string, error) {
	apiKey = strings.TrimSpace(apiKey)
	if apiKey == "" {
		return "", fmt.Errorf("missing gemini api key")
	}
	if timeout <= 0 {
		timeout = 30 * time.Second
	}

	client := &http.Client{Timeout: timeout}

	// Build candidate list starting with cached working model (if any).
	candidates := buildCandidates()
	var lastErr error
	var sawTransient bool
	tried := make(map[string]bool, len(candidates)+2)

	for _, model := range candidates {
		if tried[model] {
			continue
		}
		tried[model] = true

		text, retryNext, transient, callErr := callModel(ctx, client, apiKey, model, parts)
		if callErr == nil {
			setCachedModel(model)
			return cleanJSON(text), nil
		}
		lastErr = callErr
		if transient {
			sawTransient = true
			// Don't stick to an overloaded cached model on the next call.
			if getCachedModel() == model {
				setCachedModel("")
			}
		}
		if !retryNext {
			return "", callErr
		}
	}

	// If models were unavailable/retired, dynamically discover the newest active Flash model.
	discovered, discErr := discoverBestFlashModel(ctx, client, apiKey, tried)
	if discErr == nil && discovered != "" {
		text, _, transient, callErr := callModel(ctx, client, apiKey, discovered, parts)
		if callErr == nil {
			setCachedModel(discovered)
			return cleanJSON(text), nil
		}
		if transient {
			sawTransient = true
		}
		lastErr = callErr
	}

	// Brief backoff retry on the primary model if everything hit a transient 503 spike.
	if sawTransient && ctx.Err() == nil && len(PreferredModels) > 0 {
		select {
		case <-time.After(1200 * time.Millisecond):
		case <-ctx.Done():
			return "", fmt.Errorf("Our AI chef is taking too long — please try again.")
		}
		if text, _, _, callErr := callModel(ctx, client, apiKey, PreferredModels[0], parts); callErr == nil {
			setCachedModel(PreferredModels[0])
			return cleanJSON(text), nil
		}
		return "", fmt.Errorf("Our AI chef is busy right now — please tap Extract again in a few seconds.")
	}

	if lastErr != nil {
		return "", lastErr
	}
	return "", fmt.Errorf("Our AI chef is busy right now — please try again in a moment.")
}

func getCachedModel() string {
	modelCacheMu.RLock()
	defer modelCacheMu.RUnlock()
	return cachedModel
}

func buildCandidates() []string {
	cached := getCachedModel()
	if cached == "" {
		return append([]string(nil), PreferredModels...)
	}
	out := make([]string, 0, len(PreferredModels)+1)
	out = append(out, cached)
	out = append(out, PreferredModels...)
	return out
}

func setCachedModel(model string) {
	modelCacheMu.Lock()
	cachedModel = model
	modelCacheMu.Unlock()
}

func buildPayload(model string, parts []Part) ([]byte, error) {
	genCfg := map[string]any{
		"responseMimeType": "application/json",
	}
	if strings.HasPrefix(model, "gemini-2.5-") {
		genCfg["thinkingConfig"] = map[string]any{"thinkingBudget": 0}
	}
	payload := map[string]any{
		"contents": []map[string]any{
			{"parts": parts},
		},
		"generationConfig": genCfg,
	}
	return json.Marshal(payload)
}

func callModel(ctx context.Context, client *http.Client, apiKey, model string, parts []Part) (string, bool, bool, error) {
	rawBody, err := buildPayload(model, parts)
	if err != nil {
		return "", false, false, err
	}
	endpoint := fmt.Sprintf("%s/models/%s:generateContent?key=%s", baseURL, model, apiKey)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(rawBody))
	if err != nil {
		return "", false, false, err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return "", true, true, fmt.Errorf("Our AI chef is temporarily unreachable — please try again.")
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		errMsg := strings.TrimSpace(string(b))
		lower := strings.ToLower(errMsg)

		// Fail over automatically on transient overload / high demand / 5xx / 429.
		if resp.StatusCode == http.StatusServiceUnavailable ||
			resp.StatusCode == http.StatusInternalServerError ||
			resp.StatusCode == http.StatusBadGateway ||
			resp.StatusCode == http.StatusGatewayTimeout ||
			resp.StatusCode == http.StatusTooManyRequests ||
			strings.Contains(lower, "high demand") ||
			strings.Contains(lower, "overloaded") ||
			strings.Contains(lower, "unavailable") ||
			strings.Contains(lower, "resource_exhausted") {
			return "", true, true, fmt.Errorf("Our AI chef is busy right now — please try again in a few seconds.")
		}

		// Fail over automatically when a model ID is shut down, missing, deprecated, or unsupported.
		if resp.StatusCode == http.StatusNotFound ||
			strings.Contains(lower, "not found") ||
			strings.Contains(lower, "not available") ||
			strings.Contains(lower, "is no longer available") ||
			strings.Contains(lower, "deprecated") ||
			strings.Contains(lower, "shut down") ||
			strings.Contains(lower, "not supported for generatecontent") {
			return "", true, false, fmt.Errorf("AI model temporarily unavailable — retrying another model failed.")
		}
		if strings.Contains(lower, "api_key_invalid") || strings.Contains(lower, "api key not valid") {
			return "", false, false, fmt.Errorf("AI service is temporarily unavailable — please try again later.")
		}
		return "", false, false, fmt.Errorf("Could not analyze this recipe right now — please try again.")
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
		return "", false, false, fmt.Errorf("Could not read AI response — please try again.")
	}
	if len(apiResp.Candidates) == 0 || len(apiResp.Candidates[0].Content.Parts) == 0 {
		return "", false, false, fmt.Errorf("Could not detect a recipe — try a clearer photo or recording.")
	}
	return apiResp.Candidates[0].Content.Parts[0].Text, false, false, nil
}

func discoverBestFlashModel(ctx context.Context, client *http.Client, apiKey string, tried map[string]bool) (string, error) {
	endpoint := fmt.Sprintf("%s/models?key=%s", baseURL, apiKey)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return "", fmt.Errorf("list models status %d", resp.StatusCode)
	}

	var listResp struct {
		Models []struct {
			Name                       string   `json:"name"`
			SupportedGenerationMethods []string `json:"supportedGenerationMethods"`
		} `json:"models"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&listResp); err != nil {
		return "", err
	}

	type scored struct {
		id    string
		score int
	}
	var pool []scored
	for _, m := range listResp.Models {
		id := strings.TrimPrefix(m.Name, "models/")
		if tried[id] {
			continue
		}
		supportsGen := false
		for _, method := range m.SupportedGenerationMethods {
			if method == "generateContent" {
				supportsGen = true
				break
			}
		}
		if !supportsGen {
			continue
		}
		lower := strings.ToLower(id)
		if !strings.HasPrefix(lower, "gemini-") {
			continue
		}
		if strings.Contains(lower, "tts") ||
			strings.Contains(lower, "image") ||
			strings.Contains(lower, "embedding") ||
			strings.Contains(lower, "robotics") ||
			strings.Contains(lower, "computer-use") ||
			strings.Contains(lower, "live") ||
			strings.Contains(lower, "veo") ||
			strings.Contains(lower, "lyria") ||
			strings.Contains(lower, "aqa") {
			continue
		}

		score := 10
		if strings.Contains(lower, "flash-lite") {
			score += 40
		} else if strings.Contains(lower, "flash") {
			score += 35
		} else if strings.Contains(lower, "hydrogen") {
			score += 30
		}
		if !strings.Contains(lower, "exp") && !strings.Contains(lower, "preview") {
			score += 10
		}
		pool = append(pool, scored{id: id, score: score})
	}
	if len(pool) == 0 {
		return "", fmt.Errorf("no compatible gemini models discovered")
	}

	sort.Slice(pool, func(i, j int) bool {
		if pool[i].score != pool[j].score {
			return pool[i].score > pool[j].score
		}
		return pool[i].id > pool[j].id
	})
	return pool[0].id, nil
}

func cleanJSON(raw string) string {
	s := strings.TrimSpace(raw)
	if strings.HasPrefix(s, "```") {
		if idx := strings.Index(s, "\n"); idx != -1 {
			s = s[idx+1:]
		}
		s = strings.TrimSuffix(strings.TrimSpace(s), "```")
	}
	return strings.TrimSpace(s)
}
