package gemini

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestGenerateJSONFallsBackAndAutoDiscovers(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/models" {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"models": []map[string]any{
					{
						"name":                       "models/gemini-5-flash-lite",
						"supportedGenerationMethods": []string{"generateContent"},
					},
					{
						"name":                       "models/gemini-5-flash-tts",
						"supportedGenerationMethods": []string{"generateContent"},
					},
				},
			})
			return
		}
		if strings.Contains(r.URL.Path, "gemini-5-flash-lite:generateContent") {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"candidates": []map[string]any{
					{
						"content": map[string]any{
							"parts": []map[string]any{
								{"text": "```json\n{\"ok\":true}\n```"},
							},
						},
					},
				},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"error":{"message":"Model is not available"}}`))
	}))
	defer srv.Close()

	origBase := baseURL
	baseURL = srv.URL
	setCachedModel("")
	defer func() {
		baseURL = origBase
		setCachedModel("")
	}()

	got, err := GenerateJSON(context.Background(), "test-key", []Part{{"text": "hello"}}, 5*time.Second)
	if err != nil {
		t.Fatalf("expected auto-discovery to succeed, got error: %v", err)
	}
	if got != `{"ok":true}` {
		t.Fatalf("unexpected response: %s", got)
	}
}

func TestGenerateJSONFailsOverOn503HighDemand(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, PreferredModels[0]+":generateContent") {
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"error":{"code":503,"message":"This model is currently experiencing high demand"}}`))
			return
		}
		if strings.Contains(r.URL.Path, PreferredModels[1]+":generateContent") {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"candidates": []map[string]any{
					{
						"content": map[string]any{
							"parts": []map[string]any{
								{"text": `{"title":"Paneer Tikka"}`},
							},
						},
					},
				},
			})
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer srv.Close()

	origBase := baseURL
	baseURL = srv.URL
	setCachedModel("")
	defer func() {
		baseURL = origBase
		setCachedModel("")
	}()

	got, err := GenerateJSON(context.Background(), "test-key", []Part{{"text": "scan"}}, 5*time.Second)
	if err != nil {
		t.Fatalf("expected 503 failover to succeed, got error: %v", err)
	}
	if got != `{"title":"Paneer Tikka"}` {
		t.Fatalf("unexpected response: %s", got)
	}
}
