-- ForkLab Postgres AI Response Cache (Zero-card, persistent across serverless cold starts)

-- Global cache for arbitrary food nutrition lookups (e.g. "2 aloo parathas with curd")
CREATE TABLE IF NOT EXISTS food_estimates_cache (
    normalized_query TEXT PRIMARY KEY,
    label            TEXT NOT NULL,
    serving_note     TEXT NOT NULL DEFAULT '',
    macros           JSONB NOT NULL,
    hit_count        INT NOT NULL DEFAULT 1 CHECK (hit_count >= 1),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Immutable per-(version_id, goal) cache for AI Healthier Swaps.
-- Because recipe_versions are immutable commits, cached swaps never go stale
-- and automatically clean up via ON DELETE CASCADE when a dish is deleted.
CREATE TABLE IF NOT EXISTS tweak_proposals_cache (
    version_id UUID NOT NULL REFERENCES recipe_versions(id) ON DELETE CASCADE,
    goal       TEXT NOT NULL,
    proposal   JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (version_id, goal)
);
