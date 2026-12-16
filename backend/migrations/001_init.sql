-- ForkLab: Git for Recipes + Macro & Cost Lab
-- Initial PostgreSQL schema covering all 9 core tables.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Users & daily macro targets
CREATE TABLE IF NOT EXISTS users (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email              TEXT NOT NULL UNIQUE,
    display_name       TEXT NOT NULL,
    daily_kcal_target  NUMERIC(8, 2) NOT NULL DEFAULT 2000,
    protein_target_g   NUMERIC(8, 2) NOT NULL DEFAULT 140,
    carbs_target_g     NUMERIC(8, 2) NOT NULL DEFAULT 220,
    fat_target_g       NUMERIC(8, 2) NOT NULL DEFAULT 65,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Canonical Ingredient Library (IFCT Indian Food Tables + USDA + local INR pricing)
CREATE TABLE IF NOT EXISTS ingredients (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name             TEXT NOT NULL UNIQUE,
    category         TEXT NOT NULL DEFAULT 'general',
    aliases          TEXT[] NOT NULL DEFAULT '{}',
    kcal_per_100g    NUMERIC(8, 2) NOT NULL CHECK (kcal_per_100g >= 0),
    protein_per_100g NUMERIC(8, 2) NOT NULL CHECK (protein_per_100g >= 0),
    carbs_per_100g   NUMERIC(8, 2) NOT NULL CHECK (carbs_per_100g >= 0),
    fat_per_100g     NUMERIC(8, 2) NOT NULL CHECK (fat_per_100g >= 0),
    fiber_per_100g   NUMERIC(8, 2) NOT NULL DEFAULT 0 CHECK (fiber_per_100g >= 0),
    price_per_kg_inr NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (price_per_kg_inr >= 0),
    -- Ingredient-specific unit -> gram overrides, e.g. {"tbsp": 14, "katori": 150, "piece": 50}
    unit_grams       JSONB NOT NULL DEFAULT '{}'::jsonb,
    source           TEXT NOT NULL DEFAULT 'custom',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ingredients_name_trgm
    ON ingredients USING GIN (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_ingredients_aliases_gin
    ON ingredients USING GIN (aliases);

-- 3. Dishes (repository equivalent in Git)
CREATE TABLE IF NOT EXISTS dishes (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title             TEXT NOT NULL,
    description       TEXT NOT NULL DEFAULT '',
    status            TEXT NOT NULL DEFAULT 'testing'
                      CHECK (status IN ('to_try', 'testing', 'perfected')),
    source_url        TEXT NOT NULL DEFAULT '',
    tags              TEXT[] NOT NULL DEFAULT '{}',
    default_branch_id UUID,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dishes_user_status ON dishes (user_id, status);

-- 4. Branches (named experiments: main, high-protein, cafe-style)
CREATE TABLE IF NOT EXISTS branches (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dish_id         UUID NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    head_version_id UUID,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (dish_id, name)
);

CREATE INDEX IF NOT EXISTS idx_branches_dish ON branches (dish_id);

-- 5. Recipe Versions (immutable Git commits)
CREATE TABLE IF NOT EXISTS recipe_versions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dish_id           UUID NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
    branch_id         UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    parent_version_id UUID REFERENCES recipe_versions(id) ON DELETE SET NULL,
    version_label     TEXT NOT NULL,
    commit_message    TEXT NOT NULL DEFAULT '',
    servings          NUMERIC(6, 2) NOT NULL DEFAULT 1 CHECK (servings > 0),
    prep_minutes      INT NOT NULL DEFAULT 0 CHECK (prep_minutes >= 0),
    cook_minutes      INT NOT NULL DEFAULT 0 CHECK (cook_minutes >= 0),
    -- Ordered list of steps: [{"order": 1, "instruction": "...", "duration_min": 5}]
    steps             JSONB NOT NULL DEFAULT '[]'::jsonb,
    -- Cached total nutrition & cost for the entire recipe (divide by servings for per-serving)
    total_kcal        NUMERIC(10, 2) NOT NULL DEFAULT 0,
    total_protein_g   NUMERIC(10, 2) NOT NULL DEFAULT 0,
    total_carbs_g     NUMERIC(10, 2) NOT NULL DEFAULT 0,
    total_fat_g       NUMERIC(10, 2) NOT NULL DEFAULT 0,
    total_fiber_g     NUMERIC(10, 2) NOT NULL DEFAULT 0,
    total_cost_inr    NUMERIC(10, 2) NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recipe_versions_dish_branch
    ON recipe_versions (dish_id, branch_id, created_at DESC);

-- Deferred FKs for circular references between dishes -> branches -> recipe_versions (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_dishes_default_branch') THEN
        ALTER TABLE dishes
            ADD CONSTRAINT fk_dishes_default_branch
            FOREIGN KEY (default_branch_id) REFERENCES branches(id)
            ON DELETE SET NULL
            DEFERRABLE INITIALLY DEFERRED;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_branches_head_version') THEN
        ALTER TABLE branches
            ADD CONSTRAINT fk_branches_head_version
            FOREIGN KEY (head_version_id) REFERENCES recipe_versions(id)
            ON DELETE SET NULL
            DEFERRABLE INITIALLY DEFERRED;
    END IF;
END $$;

-- 6. Version Ingredients (exact line items on an immutable recipe commit)
CREATE TABLE IF NOT EXISTS version_ingredients (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version_id      UUID NOT NULL REFERENCES recipe_versions(id) ON DELETE CASCADE,
    ingredient_id   UUID REFERENCES ingredients(id) ON DELETE RESTRICT,
    display_name    TEXT NOT NULL,
    raw_text        TEXT NOT NULL DEFAULT '',
    quantity        NUMERIC(10, 3) NOT NULL CHECK (quantity > 0),
    unit            TEXT NOT NULL,
    resolved_grams  NUMERIC(10, 2) NOT NULL CHECK (resolved_grams >= 0),
    -- Flags vague Reel measurements like "a pinch" or "1 katori" for user review
    confidence      TEXT NOT NULL DEFAULT 'exact'
                    CHECK (confidence IN ('exact', 'estimated', 'needs_review')),
    sort_order      INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_version_ingredients_version
    ON version_ingredients (version_id, sort_order);

-- 7. Cook Logs (tasting notes, scores & photos attached to a specific version)
CREATE TABLE IF NOT EXISTS cook_logs (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version_id     UUID NOT NULL REFERENCES recipe_versions(id) ON DELETE CASCADE,
    user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating         NUMERIC(3, 1) CHECK (rating >= 0 AND rating <= 10),
    notes          TEXT NOT NULL DEFAULT '',
    -- Optional tasting sliders: {"salt": 7, "spice": 8, "acidity": 6, "texture": 9}
    flavor_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
    photo_url      TEXT NOT NULL DEFAULT '',
    cooked_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cook_logs_version ON cook_logs (version_id, cooked_at DESC);

-- 8. Daily Meal Logs (whole-day fitness macro tracking with immutable snapshots)
CREATE TABLE IF NOT EXISTS daily_meal_logs (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    log_date           DATE NOT NULL DEFAULT CURRENT_DATE,
    meal_slot          TEXT NOT NULL DEFAULT 'meal'
                       CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner', 'snack', 'meal')),
    -- Nullable so quick-add items ("2 boiled eggs", "eating out") work without a recipe
    version_id         UUID REFERENCES recipe_versions(id) ON DELETE SET NULL,
    label              TEXT NOT NULL,
    servings           NUMERIC(6, 2) NOT NULL DEFAULT 1 CHECK (servings > 0),
    -- Snapshotted totals for this entry so future recipe edits never mutate history
    snapshot_kcal      NUMERIC(10, 2) NOT NULL DEFAULT 0,
    snapshot_protein_g NUMERIC(10, 2) NOT NULL DEFAULT 0,
    snapshot_carbs_g   NUMERIC(10, 2) NOT NULL DEFAULT 0,
    snapshot_fat_g     NUMERIC(10, 2) NOT NULL DEFAULT 0,
    snapshot_fiber_g   NUMERIC(10, 2) NOT NULL DEFAULT 0,
    snapshot_cost_inr  NUMERIC(10, 2) NOT NULL DEFAULT 0,
    logged_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_daily_meal_logs_user_date
    ON daily_meal_logs (user_id, log_date DESC);

-- 9. Async Instagram Reel / URL Import Jobs
CREATE TABLE IF NOT EXISTS import_jobs (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_url     TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'queued'
                   CHECK (status IN ('queued', 'extracting', 'ready', 'failed')),
    dish_id        UUID REFERENCES dishes(id) ON DELETE SET NULL,
    raw_caption    TEXT NOT NULL DEFAULT '',
    raw_transcript TEXT NOT NULL DEFAULT '',
    error_message  TEXT NOT NULL DEFAULT '',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_user_status ON import_jobs (user_id, status, created_at DESC);
