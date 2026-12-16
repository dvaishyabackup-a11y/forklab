package importer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"log/slog"
	"net/http"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/forklab/backend/internal/store"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

const queueKey = "forklab:import_jobs"

type queuePayload struct {
	JobID     uuid.UUID `json:"job_id"`
	UserID    uuid.UUID `json:"user_id"`
	SourceURL string    `json:"source_url"`
	Caption   string    `json:"caption"`
}

// Worker consumes Reel/URL import jobs from Redis using a concurrent goroutine pool,
// or executes them inline when running on scale-to-zero serverless platforms like Cloud Run.
type Worker struct {
	rdb          *redis.Client
	store        *store.Store
	geminiAPIKey string
	logger       *slog.Logger
	concurrency  int
	inlineMode   bool
}

func NewWorker(rdb *redis.Client, st *store.Store, geminiAPIKey string, concurrency int, inlineMode bool, logger *slog.Logger) *Worker {
	if concurrency <= 0 {
		concurrency = 2
	}
	return &Worker{
		rdb:          rdb,
		store:        st,
		geminiAPIKey: geminiAPIKey,
		logger:       logger,
		concurrency:  concurrency,
		inlineMode:   inlineMode,
	}
}

// Enqueue pushes an import job onto Redis, or processes it immediately in inlineMode (Cloud Run).
func (w *Worker) Enqueue(ctx context.Context, jobID, userID uuid.UUID, sourceURL, caption string) error {
	payload := queuePayload{
		JobID:     jobID,
		UserID:    userID,
		SourceURL: sourceURL,
		Caption:   caption,
	}
	if w.inlineMode || w.rdb == nil {
		w.processJob(ctx, payload)
		return nil
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return w.rdb.LPush(ctx, queueKey, raw).Err()
}

// Start launches the goroutine worker pool and blocks until ctx is cancelled.
func (w *Worker) Start(ctx context.Context) {
	if w.inlineMode || w.rdb == nil {
		w.logger.Info("reel importer running in serverless inline mode")
		<-ctx.Done()
		return
	}
	var wg sync.WaitGroup
	for i := 0; i < w.concurrency; i++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			w.runLoop(ctx, workerID)
		}(i + 1)
	}
	<-ctx.Done()
	wg.Wait()
}

func (w *Worker) runLoop(ctx context.Context, workerID int) {
	w.logger.Info("reel importer worker started", "worker_id", workerID)
	for {
		if ctx.Err() != nil {
			return
		}
		res, err := w.rdb.BRPop(ctx, 2*time.Second, queueKey).Result()
		if err != nil {
			if errors.Is(err, redis.Nil) || errors.Is(err, context.Canceled) {
				continue
			}
			w.logger.Error("redis brpop error", "worker_id", workerID, "error", err)
			time.Sleep(time.Second)
			continue
		}
		if len(res) < 2 {
			continue
		}

		var msg queuePayload
		if err := json.Unmarshal([]byte(res[1]), &msg); err != nil {
			w.logger.Error("invalid queue payload", "error", err)
			continue
		}
		w.processJob(ctx, msg)
	}
}

func (w *Worker) processJob(ctx context.Context, msg queuePayload) {
	jobCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	_ = w.store.UpdateImportJob(jobCtx, msg.JobID, "extracting", nil, msg.Caption, "", "")

	caption := strings.TrimSpace(msg.Caption)
	if caption == "" && msg.SourceURL != "" {
		fetched, err := fetchCaptionWithYtDlp(jobCtx, msg.SourceURL)
		if err != nil {
			w.logger.Warn("yt-dlp metadata fetch unavailable", "url", msg.SourceURL, "error", err)
			_ = w.store.UpdateImportJob(jobCtx, msg.JobID, "failed", nil, "", "",
				"Could not auto-fetch Reel metadata (Instagram may rate-limit server IPs). Paste the Reel caption text and retry.")
			return
		}
		caption = fetched
	}

	extracted, err := ExtractRecipe(jobCtx, msg.SourceURL, caption, "", w.geminiAPIKey)
	if err != nil {
		_ = w.store.UpdateImportJob(jobCtx, msg.JobID, "failed", nil, caption, "", err.Error())
		return
	}

	// Fuzzy-match extracted ingredient names against the PostgreSQL canonical ingredient library.
	ingInputs := make([]store.IngredientInput, 0, len(extracted.Ingredients))
	for _, ext := range extracted.Ingredients {
		var matchedID *uuid.UUID
		displayName := ext.Name

		candidates, searchErr := w.store.SearchIngredients(jobCtx, ext.Name, 1)
		if searchErr == nil && len(candidates) > 0 {
			id := candidates[0].ID
			matchedID = &id
			displayName = candidates[0].Name
		}

		ingInputs = append(ingInputs, store.IngredientInput{
			IngredientID: matchedID,
			DisplayName:  displayName,
			RawText:      ext.RawText,
			Quantity:     ext.Quantity,
			Unit:         ext.Unit,
		})
	}

	dish, _, err := w.store.CreateDishWithInitialVersion(jobCtx, store.CreateDishInput{
		UserID:        msg.UserID,
		Title:         extracted.Title,
		Description:   extracted.Description,
		Status:        "to_try",
		SourceURL:     msg.SourceURL,
		Tags:          []string{"reel-import"},
		Servings:      extracted.Servings,
		CommitMessage: "Imported from Reel",
		Steps:         extracted.Steps,
		Ingredients:   ingInputs,
	})
	if err != nil {
		_ = w.store.UpdateImportJob(jobCtx, msg.JobID, "failed", nil, caption, "", fmt.Sprintf("save imported dish: %v", err))
		return
	}

	if err := w.store.UpdateImportJob(jobCtx, msg.JobID, "ready", &dish.ID, caption, "", ""); err != nil {
		w.logger.Error("failed to mark import job ready", "job_id", msg.JobID, "error", err)
	}
	w.logger.Info("reel import completed", "job_id", msg.JobID, "dish_id", dish.ID, "title", dish.Title)
}

func fetchCaptionWithYtDlp(ctx context.Context, sourceURL string) (string, error) {
	if _, err := exec.LookPath("yt-dlp"); err == nil {
		cmd := exec.CommandContext(ctx, "yt-dlp", "--skip-download", "--dump-single-json", "--no-warnings", sourceURL)
		if out, err := cmd.Output(); err == nil {
			var meta struct {
				Title       string `json:"title"`
				Description string `json:"description"`
			}
			if err := json.Unmarshal(out, &meta); err == nil {
				combined := strings.TrimSpace(meta.Title + "\n" + meta.Description)
				if combined != "" {
					return combined, nil
				}
			}
		}
	}
	return fetchPublicReelCaptionHTTP(ctx, sourceURL)
}

var (
	igShortcodeRe = regexp.MustCompile(`instagram\.com/(?:reel|reels|p)/([A-Za-z0-9_-]+)`)
	captionDivRe  = regexp.MustCompile(`(?is)class=["'][^"']*Caption[^"']*["'][^>]*>(.*?)</div>`)
	ogDescRe      = regexp.MustCompile(`(?is)<meta[^>]+(?:property|name)=["'](?:og:description|description)["'][^>]+content=["']([^"']+)["']`)
	htmlTagRe     = regexp.MustCompile(`<[^>]+>`)
)

func fetchPublicReelCaptionHTTP(ctx context.Context, sourceURL string) (string, error) {
	candidates := []string{}
	if m := igShortcodeRe.FindStringSubmatch(sourceURL); len(m) > 1 {
		candidates = append(candidates,
			fmt.Sprintf("https://www.instagram.com/reel/%s/embed/captioned/", m[1]),
			fmt.Sprintf("https://www.instagram.com/p/%s/embed/captioned/", m[1]),
		)
	}
	candidates = append(candidates, sourceURL)

	client := &http.Client{Timeout: 8 * time.Second}
	for _, u := range candidates {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
		if err != nil {
			continue
		}
		req.Header.Set("User-Agent", "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36")
		req.Header.Set("Accept-Language", "en-US,en;q=0.9")

		resp, err := client.Do(req)
		if err != nil {
			continue
		}
		bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
		resp.Body.Close()
		if resp.StatusCode >= 400 {
			continue
		}
		page := string(bodyBytes)

		if m := captionDivRe.FindStringSubmatch(page); len(m) > 1 {
			cleaned := html.UnescapeString(htmlTagRe.ReplaceAllString(strings.ReplaceAll(m[1], "<br", "\n<br"), " "))
			cleaned = strings.TrimSpace(cleaned)
			if len(cleaned) >= 25 {
				return cleaned, nil
			}
		}
		if m := ogDescRe.FindStringSubmatch(page); len(m) > 1 {
			cleaned := strings.TrimSpace(html.UnescapeString(m[1]))
			if len(cleaned) >= 25 && !strings.Contains(strings.ToLower(cleaned), "create an account or log in to instagram") {
				return cleaned, nil
			}
		}
	}
	return "", fmt.Errorf("no public caption found")
}
