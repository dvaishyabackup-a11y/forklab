package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/forklab/backend/internal/domain"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// CreateCookLogInput defines payload for logging post-cook tasting feedback on a version.
type CreateCookLogInput struct {
	VersionID     uuid.UUID          `json:"-"`
	UserID        uuid.UUID          `json:"-"`
	Rating        float64            `json:"rating"`
	Notes         string             `json:"notes"`
	FlavorProfile map[string]float64 `json:"flavor_profile"`
	PhotoURL      string             `json:"photo_url"`
}

// LogMealInput supports either 1-tap logging from a recipe version OR quick-add macros.
type LogMealInput struct {
	UserID    uuid.UUID     `json:"-"`
	LogDate   string        `json:"log_date"` // YYYY-MM-DD (defaults to today)
	MealSlot  string        `json:"meal_slot"`
	VersionID *uuid.UUID    `json:"version_id,omitempty"`
	Servings  float64       `json:"servings"`
	Label     string        `json:"label"`
	Macros    domain.Macros `json:"macros"`
	CostINR   float64       `json:"cost_inr"`
}

// ListDishSummaries returns dishes enriched with their default branch head macros, cost, and average rating.
// When fitsRemaining is true, filters to dishes whose per-serving calories fit today's remaining budget.
func (s *Store) ListDishSummaries(ctx context.Context, userID uuid.UUID, status string, fitsRemaining bool, maxKcal float64) ([]domain.DishSummary, error) {
	if userID == uuid.Nil {
		userID = DefaultDevUserID
	}

	rows, err := s.pool.Query(ctx, `
		SELECT
			d.id, d.user_id, d.title, d.description, d.status, d.source_url, d.tags,
			d.default_branch_id, d.created_at, d.updated_at,
			rv.id AS head_version_id,
			COALESCE(rv.version_label, '') AS head_version_label,
			COALESCE(rv.servings, 1) AS servings,
			COALESCE(rv.total_kcal, 0) AS total_kcal,
			COALESCE(rv.total_protein_g, 0) AS total_protein_g,
			COALESCE(rv.total_carbs_g, 0) AS total_carbs_g,
			COALESCE(rv.total_fat_g, 0) AS total_fat_g,
			COALESCE(rv.total_fiber_g, 0) AS total_fiber_g,
			COALESCE(rv.total_cost_inr, 0) AS total_cost_inr,
			(SELECT AVG(cl.rating) FROM cook_logs cl
			 JOIN recipe_versions v2 ON v2.id = cl.version_id
			 WHERE v2.dish_id = d.id) AS avg_rating,
			(SELECT COUNT(*) FROM branches b2 WHERE b2.dish_id = d.id) AS branch_count
		FROM dishes d
		LEFT JOIN branches b ON b.id = d.default_branch_id
		LEFT JOIN recipe_versions rv ON rv.id = b.head_version_id
		WHERE d.user_id = $1
		  AND ($2 = '' OR d.status = $2)
		ORDER BY d.updated_at DESC
	`, userID, status)
	if err != nil {
		return nil, fmt.Errorf("list dish summaries: %w", err)
	}
	defer rows.Close()

	out := make([]domain.DishSummary, 0)
	for rows.Next() {
		var ds domain.DishSummary
		var servings, totKcal, totProt, totCarbs, totFat, totFiber, totCost float64
		if err := rows.Scan(
			&ds.ID, &ds.UserID, &ds.Title, &ds.Description, &ds.Status, &ds.SourceURL, &ds.Tags,
			&ds.DefaultBranchID, &ds.CreatedAt, &ds.UpdatedAt,
			&ds.HeadVersionID, &ds.HeadVersionLabel,
			&servings, &totKcal, &totProt, &totCarbs, &totFat, &totFiber, &totCost,
			&ds.AvgRating, &ds.BranchCount,
		); err != nil {
			return nil, err
		}

		if servings <= 0 {
			servings = 1
		}
		ds.PerServing = domain.Macros{
			Kcal:     round2(totKcal / servings),
			ProteinG: round2(totProt / servings),
			CarbsG:   round2(totCarbs / servings),
			FatG:     round2(totFat / servings),
			FiberG:   round2(totFiber / servings),
		}
		ds.CostPerServing = round2(totCost / servings)

		if fitsRemaining && maxKcal > 0 && ds.PerServing.Kcal > maxKcal {
			continue
		}
		out = append(out, ds)
	}
	return out, rows.Err()
}

// CreateCookLog attaches a tasting score and note to a specific recipe version.
func (s *Store) CreateCookLog(ctx context.Context, input CreateCookLogInput) (domain.CookLog, error) {
	if input.UserID == uuid.Nil {
		input.UserID = DefaultDevUserID
	}
	if input.FlavorProfile == nil {
		input.FlavorProfile = map[string]float64{}
	}
	fpJSON, err := json.Marshal(input.FlavorProfile)
	if err != nil {
		return domain.CookLog{}, fmt.Errorf("marshal flavor_profile: %w", err)
	}

	var cl domain.CookLog
	err = s.pool.QueryRow(ctx, `
		INSERT INTO cook_logs (version_id, user_id, rating, notes, flavor_profile, photo_url)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, version_id, user_id, rating, notes, photo_url, cooked_at
	`, input.VersionID, input.UserID, input.Rating, input.Notes, fpJSON, input.PhotoURL).Scan(
		&cl.ID, &cl.VersionID, &cl.UserID, &cl.Rating, &cl.Notes, &cl.PhotoURL, &cl.CookedAt,
	)
	if err != nil {
		return domain.CookLog{}, fmt.Errorf("insert cook log: %w", err)
	}
	cl.FlavorProfile = input.FlavorProfile
	return cl, nil
}

// ListCookLogs fetches tasting history for a recipe version.
func (s *Store) ListCookLogs(ctx context.Context, versionID uuid.UUID) ([]domain.CookLog, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, version_id, user_id, COALESCE(rating, 0), notes, flavor_profile, photo_url, cooked_at
		FROM cook_logs
		WHERE version_id = $1
		ORDER BY cooked_at DESC
	`, versionID)
	if err != nil {
		return nil, fmt.Errorf("list cook logs: %w", err)
	}
	defer rows.Close()

	logs := make([]domain.CookLog, 0)
	for rows.Next() {
		var cl domain.CookLog
		var fpRaw []byte
		if err := rows.Scan(
			&cl.ID, &cl.VersionID, &cl.UserID, &cl.Rating, &cl.Notes, &fpRaw, &cl.PhotoURL, &cl.CookedAt,
		); err != nil {
			return nil, err
		}
		cl.FlavorProfile = map[string]float64{}
		if len(fpRaw) > 0 {
			_ = json.Unmarshal(fpRaw, &cl.FlavorProfile)
		}
		logs = append(logs, cl)
	}
	return logs, rows.Err()
}

// GetUserTargets loads daily macro goals for a user.
func (s *Store) GetUserTargets(ctx context.Context, userID uuid.UUID) (domain.UserTargets, error) {
	if userID == uuid.Nil {
		userID = DefaultDevUserID
	}
	var t domain.UserTargets
	err := s.pool.QueryRow(ctx, `
		SELECT id, display_name, daily_kcal_target, protein_target_g, carbs_target_g, fat_target_g
		FROM users
		WHERE id = $1
	`, userID).Scan(&t.UserID, &t.DisplayName, &t.DailyKcal, &t.ProteinG, &t.CarbsG, &t.FatG)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.UserTargets{}, ErrNotFound
	}
	if err != nil {
		return domain.UserTargets{}, fmt.Errorf("get user targets: %w", err)
	}
	return t, nil
}

// UpdateUserTargets updates daily kcal/protein/carbs/fat goals.
func (s *Store) UpdateUserTargets(ctx context.Context, userID uuid.UUID, t domain.UserTargets) (domain.UserTargets, error) {
	if userID == uuid.Nil {
		userID = DefaultDevUserID
	}
	var updated domain.UserTargets
	err := s.pool.QueryRow(ctx, `
		UPDATE users
		SET daily_kcal_target = $2,
		    protein_target_g  = $3,
		    carbs_target_g    = $4,
		    fat_target_g      = $5,
		    updated_at        = NOW()
		WHERE id = $1
		RETURNING id, display_name, daily_kcal_target, protein_target_g, carbs_target_g, fat_target_g
	`, userID, t.DailyKcal, t.ProteinG, t.CarbsG, t.FatG).Scan(
		&updated.UserID, &updated.DisplayName, &updated.DailyKcal, &updated.ProteinG, &updated.CarbsG, &updated.FatG,
	)
	if err != nil {
		return domain.UserTargets{}, fmt.Errorf("update user targets: %w", err)
	}
	return updated, nil
}

// LogDailyMeal inserts an immutable daily meal entry (either snapshotted from a recipe version or quick-added).
func (s *Store) LogDailyMeal(ctx context.Context, input LogMealInput) (domain.DailyMealLog, error) {
	if input.UserID == uuid.Nil {
		input.UserID = DefaultDevUserID
	}
	if input.LogDate == "" {
		input.LogDate = time.Now().Format("2006-01-02")
	}
	if input.MealSlot == "" {
		input.MealSlot = "meal"
	}
	if input.Servings <= 0 {
		input.Servings = 1
	}

	label := input.Label
	macros := input.Macros
	cost := input.CostINR

	// If logging from a recipe version, snapshot its exact per-serving macros & cost multiplied by servings eaten.
	if input.VersionID != nil {
		var dishTitle, versionLabel string
		var verServings, totKcal, totP, totC, totF, totFiber, totCost float64
		err := s.pool.QueryRow(ctx, `
			SELECT d.title, rv.version_label, rv.servings,
			       rv.total_kcal, rv.total_protein_g, rv.total_carbs_g, rv.total_fat_g, rv.total_fiber_g, rv.total_cost_inr
			FROM recipe_versions rv
			JOIN dishes d ON d.id = rv.dish_id
			WHERE rv.id = $1
		`, *input.VersionID).Scan(
			&dishTitle, &versionLabel, &verServings,
			&totKcal, &totP, &totC, &totF, &totFiber, &totCost,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return domain.DailyMealLog{}, ErrNotFound
		}
		if err != nil {
			return domain.DailyMealLog{}, fmt.Errorf("snapshot recipe version: %w", err)
		}
		if verServings <= 0 {
			verServings = 1
		}
		mult := input.Servings / verServings
		macros = domain.Macros{
			Kcal:     round2(totKcal * mult),
			ProteinG: round2(totP * mult),
			CarbsG:   round2(totC * mult),
			FatG:     round2(totF * mult),
			FiberG:   round2(totFiber * mult),
		}
		cost = round2(totCost * mult)
		if label == "" {
			label = fmt.Sprintf("%s (%s)", dishTitle, versionLabel)
		}
	}

	var entry domain.DailyMealLog
	var logDate time.Time
	err := s.pool.QueryRow(ctx, `
		INSERT INTO daily_meal_logs (
			user_id, log_date, meal_slot, version_id, label, servings,
			snapshot_kcal, snapshot_protein_g, snapshot_carbs_g, snapshot_fat_g, snapshot_fiber_g, snapshot_cost_inr
		) VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
		RETURNING id, user_id, log_date, meal_slot, version_id, label, servings,
		          snapshot_kcal, snapshot_protein_g, snapshot_carbs_g, snapshot_fat_g, snapshot_fiber_g, snapshot_cost_inr,
		          logged_at
	`, input.UserID, input.LogDate, input.MealSlot, input.VersionID, label, input.Servings,
		macros.Kcal, macros.ProteinG, macros.CarbsG, macros.FatG, macros.FiberG, cost,
	).Scan(
		&entry.ID, &entry.UserID, &logDate, &entry.MealSlot, &entry.VersionID, &entry.Label, &entry.Servings,
		&entry.SnapshotMacros.Kcal, &entry.SnapshotMacros.ProteinG, &entry.SnapshotMacros.CarbsG,
		&entry.SnapshotMacros.FatG, &entry.SnapshotMacros.FiberG, &entry.SnapshotCostINR,
		&entry.LoggedAt,
	)
	if err != nil {
		return domain.DailyMealLog{}, fmt.Errorf("insert daily meal log: %w", err)
	}
	entry.LogDate = logDate.Format("2006-01-02")
	return entry, nil
}

// DeleteDailyMealLog removes a logged entry for a user.
func (s *Store) DeleteDailyMealLog(ctx context.Context, userID, logID uuid.UUID) error {
	if userID == uuid.Nil {
		userID = DefaultDevUserID
	}
	tag, err := s.pool.Exec(ctx, `DELETE FROM daily_meal_logs WHERE id = $1 AND user_id = $2`, logID, userID)
	if err != nil {
		return fmt.Errorf("delete daily meal log: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// GetDailySummary returns targets, consumed & remaining macros, meals for `date`, and a 7-day trend.
func (s *Store) GetDailySummary(ctx context.Context, userID uuid.UUID, date string) (domain.DailySummary, error) {
	if userID == uuid.Nil {
		userID = DefaultDevUserID
	}
	if date == "" {
		date = time.Now().Format("2006-01-02")
	}

	type targetsRes struct {
		targets domain.UserTargets
		err     error
	}
	type mealsRes struct {
		meals     []domain.DailyMealLog
		consumed  domain.Macros
		totalCost float64
		err       error
	}
	type trendRes struct {
		trend []domain.DailyTrendPoint
		err   error
	}

	tCh := make(chan targetsRes, 1)
	mCh := make(chan mealsRes, 1)
	trCh := make(chan trendRes, 1)

	go func() {
		t, err := s.GetUserTargets(ctx, userID)
		tCh <- targetsRes{targets: t, err: err}
	}()

	go func() {
		rows, err := s.pool.Query(ctx, `
			SELECT id, user_id, log_date, meal_slot, version_id, label, servings,
			       snapshot_kcal, snapshot_protein_g, snapshot_carbs_g, snapshot_fat_g, snapshot_fiber_g, snapshot_cost_inr,
			       logged_at
			FROM daily_meal_logs
			WHERE user_id = $1 AND log_date = $2::date
			ORDER BY logged_at ASC
		`, userID, date)
		if err != nil {
			mCh <- mealsRes{err: fmt.Errorf("list daily logs: %w", err)}
			return
		}
		defer rows.Close()

		meals := make([]domain.DailyMealLog, 0)
		var consumed domain.Macros
		var totalCost float64

		for rows.Next() {
			var m domain.DailyMealLog
			var d time.Time
			if err := rows.Scan(
				&m.ID, &m.UserID, &d, &m.MealSlot, &m.VersionID, &m.Label, &m.Servings,
				&m.SnapshotMacros.Kcal, &m.SnapshotMacros.ProteinG, &m.SnapshotMacros.CarbsG,
				&m.SnapshotMacros.FatG, &m.SnapshotMacros.FiberG, &m.SnapshotCostINR,
				&m.LoggedAt,
			); err != nil {
				mCh <- mealsRes{err: err}
				return
			}
			m.LogDate = d.Format("2006-01-02")
			meals = append(meals, m)
			consumed.Kcal += m.SnapshotMacros.Kcal
			consumed.ProteinG += m.SnapshotMacros.ProteinG
			consumed.CarbsG += m.SnapshotMacros.CarbsG
			consumed.FatG += m.SnapshotMacros.FatG
			consumed.FiberG += m.SnapshotMacros.FiberG
			totalCost += m.SnapshotCostINR
		}
		if err := rows.Err(); err != nil {
			mCh <- mealsRes{err: err}
			return
		}
		mCh <- mealsRes{meals: meals, consumed: consumed, totalCost: totalCost}
	}()

	go func() {
		tRows, err := s.pool.Query(ctx, `
			SELECT d::date AS day,
			       COALESCE(SUM(m.snapshot_kcal), 0),
			       COALESCE(SUM(m.snapshot_protein_g), 0),
			       COALESCE(SUM(m.snapshot_carbs_g), 0),
			       COALESCE(SUM(m.snapshot_fat_g), 0),
			       COALESCE(SUM(m.snapshot_cost_inr), 0)
			FROM generate_series($2::date - INTERVAL '6 days', $2::date, INTERVAL '1 day') AS d
			LEFT JOIN daily_meal_logs m
			  ON m.user_id = $1 AND m.log_date = d::date
			GROUP BY d
			ORDER BY d ASC
		`, userID, date)
		if err != nil {
			trCh <- trendRes{err: fmt.Errorf("7d trend: %w", err)}
			return
		}
		defer tRows.Close()

		trend := make([]domain.DailyTrendPoint, 0, 7)
		for tRows.Next() {
			var pt domain.DailyTrendPoint
			var d time.Time
			if err := tRows.Scan(&d, &pt.Kcal, &pt.ProteinG, &pt.CarbsG, &pt.FatG, &pt.CostINR); err != nil {
				trCh <- trendRes{err: err}
				return
			}
			pt.Date = d.Format("2006-01-02")
			trend = append(trend, pt)
		}
		if err := tRows.Err(); err != nil {
			trCh <- trendRes{err: err}
			return
		}
		trCh <- trendRes{trend: trend}
	}()

	trTargets := <-tCh
	trMeals := <-mCh
	trTrend := <-trCh

	if trTargets.err != nil {
		return domain.DailySummary{}, trTargets.err
	}
	if trMeals.err != nil {
		return domain.DailySummary{}, trMeals.err
	}
	if trTrend.err != nil {
		return domain.DailySummary{}, trTrend.err
	}

	targets := trTargets.targets
	consumed := domain.Macros{
		Kcal:     round2(trMeals.consumed.Kcal),
		ProteinG: round2(trMeals.consumed.ProteinG),
		CarbsG:   round2(trMeals.consumed.CarbsG),
		FatG:     round2(trMeals.consumed.FatG),
		FiberG:   round2(trMeals.consumed.FiberG),
	}
	remaining := domain.Macros{
		Kcal:     round2(math.Max(0, targets.DailyKcal-consumed.Kcal)),
		ProteinG: round2(math.Max(0, targets.ProteinG-consumed.ProteinG)),
		CarbsG:   round2(math.Max(0, targets.CarbsG-consumed.CarbsG)),
		FatG:     round2(math.Max(0, targets.FatG-consumed.FatG)),
	}

	return domain.DailySummary{
		Date:      date,
		Targets:   targets,
		Consumed:  consumed,
		Remaining: remaining,
		TotalCost: round2(trMeals.totalCost),
		Meals:     trMeals.meals,
		Trend7d:   trTrend.trend,
	}, nil
}

// CreateImportJob records a queued Reel/URL import job.
func (s *Store) CreateImportJob(ctx context.Context, userID uuid.UUID, sourceURL, rawCaption string) (domain.ImportJob, error) {
	if userID == uuid.Nil {
		userID = DefaultDevUserID
	}
	var job domain.ImportJob
	err := s.pool.QueryRow(ctx, `
		INSERT INTO import_jobs (user_id, source_url, status, raw_caption)
		VALUES ($1, $2, 'queued', $3)
		RETURNING id, user_id, source_url, status, dish_id, raw_caption, raw_transcript, error_message, created_at, updated_at
	`, userID, sourceURL, rawCaption).Scan(
		&job.ID, &job.UserID, &job.SourceURL, &job.Status, &job.DishID,
		&job.RawCaption, &job.RawTranscript, &job.ErrorMessage, &job.CreatedAt, &job.UpdatedAt,
	)
	if err != nil {
		return domain.ImportJob{}, fmt.Errorf("insert import job: %w", err)
	}
	return job, nil
}

// UpdateImportJob transitions an import job's status and links the created dish when ready.
func (s *Store) UpdateImportJob(ctx context.Context, jobID uuid.UUID, status string, dishID *uuid.UUID, caption, transcript, errMsg string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE import_jobs
		SET status = $2,
		    dish_id = COALESCE($3, dish_id),
		    raw_caption = CASE WHEN $4 <> '' THEN $4 ELSE raw_caption END,
		    raw_transcript = CASE WHEN $5 <> '' THEN $5 ELSE raw_transcript END,
		    error_message = $6,
		    updated_at = NOW()
		WHERE id = $1
	`, jobID, status, dishID, caption, transcript, errMsg)
	return err
}

// GetImportJob loads a single import job status.
func (s *Store) GetImportJob(ctx context.Context, jobID uuid.UUID) (domain.ImportJob, error) {
	var job domain.ImportJob
	err := s.pool.QueryRow(ctx, `
		SELECT id, user_id, source_url, status, dish_id, raw_caption, raw_transcript, error_message, created_at, updated_at
		FROM import_jobs
		WHERE id = $1
	`, jobID).Scan(
		&job.ID, &job.UserID, &job.SourceURL, &job.Status, &job.DishID,
		&job.RawCaption, &job.RawTranscript, &job.ErrorMessage, &job.CreatedAt, &job.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ImportJob{}, ErrNotFound
	}
	if err != nil {
		return domain.ImportJob{}, fmt.Errorf("get import job: %w", err)
	}
	return job, nil
}

// ListImportJobs returns recent import jobs for a user.
func (s *Store) ListImportJobs(ctx context.Context, userID uuid.UUID, limit int) ([]domain.ImportJob, error) {
	if userID == uuid.Nil {
		userID = DefaultDevUserID
	}
	if limit <= 0 || limit > 50 {
		limit = 15
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, user_id, source_url, status, dish_id, raw_caption, raw_transcript, error_message, created_at, updated_at
		FROM import_jobs
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2
	`, userID, limit)
	if err != nil {
		return nil, fmt.Errorf("list import jobs: %w", err)
	}
	defer rows.Close()

	jobs := make([]domain.ImportJob, 0)
	for rows.Next() {
		var job domain.ImportJob
		if err := rows.Scan(
			&job.ID, &job.UserID, &job.SourceURL, &job.Status, &job.DishID,
			&job.RawCaption, &job.RawTranscript, &job.ErrorMessage, &job.CreatedAt, &job.UpdatedAt,
		); err != nil {
			return nil, err
		}
		jobs = append(jobs, job)
	}
	return jobs, rows.Err()
}
