"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Ingredient, IngredientInput, RecipeSummary } from "@/lib/types";

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: (dishId: string) => void;
}

const SAMPLE_REEL_CAPTION = `Smoky High-Protein Chicken Tikka Wraps
Serves: 2

Ingredients:
- 300g chicken breast
- 1 katori hung curd
- 1 tbsp desi ghee
- 1 medium onion
- 2 whole wheat atta

Method:
1. Toss chicken breast cubes with hung curd, smoked paprika, ginger-garlic, and lime.
2. Pan-sear on high heat with ghee until charred at the edges.
3. Wrap with pickled onions in warm whole wheat rotis.`;

export function ImportOrCreateModal({ open, onClose, onCreated }: Props) {
  const [mode, setMode] = useState<"reel" | "manual">("reel");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Reel import state
  const [reelUrl, setReelUrl] = useState("");
  const [reelCaption, setReelCaption] = useState("");
  const [jobStatus, setJobStatus] = useState("");

  // Manual creation state
  const [title, setTitle] = useState("");
  const [servings, setServings] = useState(2);
  const [stepsText, setStepsText] = useState("1. Prep and marinate ingredients.\n2. Cook over medium-high heat until golden.");
  const [ingQuery, setIngQuery] = useState("");
  const [ingOptions, setIngOptions] = useState<Ingredient[]>([]);
  const [items, setItems] = useState<IngredientInput[]>([]);
  const [preview, setPreview] = useState<RecipeSummary | null>(null);

  useEffect(() => {
    if (!open || mode !== "manual") return;
    let active = true;
    api
      .searchIngredients(ingQuery, 12)
      .then((res) => {
        if (active) setIngOptions(res.ingredients || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, mode, ingQuery]);

  useEffect(() => {
    if (!open || mode !== "manual" || items.length === 0) {
      setPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .previewRecipe(servings, items)
        .then((res) => setPreview(res.summary))
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [open, mode, servings, items]);

  if (!open) return null;

  async function handleImportReel(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    setJobStatus("Queuing job in Redis...");

    try {
      const job = await api.importReel(reelUrl, reelCaption);
      setJobStatus(`Worker status: ${job.status}`);

      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 300));
        const latest = await api.getImportJob(job.id);
        setJobStatus(`Worker status: ${latest.status}`);
        if (latest.status === "ready" && latest.dish_id) {
          onCreated(latest.dish_id);
          return;
        }
        if (latest.status === "failed") {
          setError(latest.error_message || "Import failed");
          setSubmitting(false);
          return;
        }
      }
      setError("Import timed out — check the library in a moment.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import reel");
    } finally {
      setSubmitting(false);
    }
  }

  function addIngredient(ing: Ingredient) {
    setItems((prev) => [
      ...prev,
      {
        ingredient_id: ing.id,
        display_name: ing.name,
        quantity: 100,
        unit: "g",
      },
    ]);
    setIngQuery("");
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!title.trim()) {
      setError("Give your dish a name first.");
      return;
    }
    setSubmitting(true);
    try {
      const steps = stepsText
        .split("\n")
        .map((line) => line.replace(/^\d+[\.\)]\s*/, "").trim())
        .filter(Boolean)
        .map((instruction, idx) => ({ order: idx + 1, instruction }));

      const res = await api.createDish({
        title: title.trim(),
        status: "testing",
        servings,
        commit_message: "Initial recipe v1.0",
        steps,
        ingredients: items,
      });
      onCreated(res.dish.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create dish");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2 className="serif" style={{ fontSize: "1.45rem" }}>
            Add a Dish to ForkLab
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="tabs" style={{ marginBottom: "1rem" }}>
          <button
            type="button"
            id="modal-tab-reel"
            className={`tab-btn ${mode === "reel" ? "active" : ""}`}
            onClick={() => {
              setMode("reel");
              setError("");
            }}
          >
            Import Instagram Reel
          </button>
          <button
            type="button"
            id="modal-tab-manual"
            className={`tab-btn ${mode === "manual" ? "active" : ""}`}
            onClick={() => {
              setMode("manual");
              setError("");
            }}
          >
            Create from Scratch
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {mode === "reel" ? (
          <form onSubmit={handleImportReel}>
            <div className="field">
              <label htmlFor="reel-url-input">Instagram Reel / Video URL</label>
              <input
                id="reel-url-input"
                className="input"
                placeholder="https://instagram.com/reel/..."
                value={reelUrl}
                onChange={(e) => setReelUrl(e.target.value)}
              />
            </div>

            <div className="field">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label htmlFor="reel-caption-input">Reel Caption / Ingredient Text</label>
                <button
                  type="button"
                  id="load-sample-reel-btn"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setReelUrl("https://instagram.com/reel/smoky-tikka-wraps");
                    setReelCaption(SAMPLE_REEL_CAPTION);
                  }}
                >
                  Load sample Reel
                </button>
              </div>
              <textarea
                id="reel-caption-input"
                className="textarea"
                rows={7}
                placeholder="Paste the Reel caption here (auto-extracted via Redis worker into v1.0 with matched macros & INR cost)"
                value={reelCaption}
                onChange={(e) => setReelCaption(e.target.value)}
              />
            </div>

            {jobStatus && (
              <div className="alert alert-success mono" style={{ fontSize: "0.82rem" }}>
                {jobStatus}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                id="submit-reel-import"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? "Extracting v1.0..." : "Import as v1.0"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleCreateManual}>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "0.75rem" }}>
              <div className="field">
                <label htmlFor="dish-title-input">Dish Name</label>
                <input
                  id="dish-title-input"
                  className="input"
                  placeholder="e.g. Crispy Garlic Chilli Tofu"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="dish-servings-input">Servings</label>
                <input
                  id="dish-servings-input"
                  type="number"
                  min={0.5}
                  step={0.5}
                  className="input mono"
                  value={servings}
                  onChange={(e) => setServings(Number(e.target.value) || 1)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="manual-ing-search">Add Ingredients (Indian + Global Library)</label>
              <input
                id="manual-ing-search"
                className="input"
                placeholder="Search paneer, dahi, chicken, ghee, oats..."
                value={ingQuery}
                onChange={(e) => setIngQuery(e.target.value)}
              />
              {ingOptions.length > 0 && (
                <div className="chip-group" style={{ marginTop: "0.45rem" }}>
                  {ingOptions.slice(0, 6).map((ing) => (
                    <button
                      type="button"
                      key={ing.id}
                      className="chip"
                      onClick={() => addIngredient(ing)}
                    >
                      + {ing.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {items.length > 0 && (
              <div style={{ marginBottom: "0.9rem" }}>
                {items.map((item, idx) => (
                  <div
                    key={`${item.display_name}-${idx}`}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1.6fr 0.7fr 0.7fr auto",
                      gap: "0.45rem",
                      marginBottom: "0.4rem",
                      alignItems: "center",
                    }}
                  >
                    <span style={{ fontSize: "0.88rem", fontWeight: 500 }}>{item.display_name}</span>
                    <input
                      type="number"
                      step="any"
                      className="input mono"
                      value={item.quantity}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        setItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, quantity: val } : it))
                        );
                      }}
                    />
                    <input
                      className="input mono"
                      value={item.unit}
                      onChange={(e) => {
                        const unit = e.target.value;
                        setItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, unit } : it))
                        );
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {preview && (
              <div className="alert alert-success mono" style={{ fontSize: "0.82rem" }}>
                Per serving: {preview.per_serving_macros.kcal} kcal ·{" "}
                {preview.per_serving_macros.protein_g}g P · {preview.per_serving_macros.carbs_g}g C
                · {preview.per_serving_macros.fat_g}g F · ₹{preview.cost_per_serving_inr}/plate
              </div>
            )}

            <div className="field">
              <label htmlFor="manual-steps-input">Steps (one per line)</label>
              <textarea
                id="manual-steps-input"
                className="textarea"
                rows={4}
                value={stepsText}
                onChange={(e) => setStepsText(e.target.value)}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                id="submit-manual-dish"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? "Creating..." : "Create Dish v1.0"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
