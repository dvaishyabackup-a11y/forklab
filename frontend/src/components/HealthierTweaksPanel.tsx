"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type {
  Branch,
  IngredientInput,
  RecipeStep,
  RecipeVersion,
  SwapOption,
  TweakProposal,
} from "@/lib/types";

type Goal = "balanced" | "higher_protein" | "lower_calorie";

interface Props {
  dishId: string;
  version: RecipeVersion;
  existingBranches: Branch[];
  onSavedNewVersion: (branchId: string, newVersionId: string) => Promise<void>;
  onCustomizeInEditor: (
    ingredients: IngredientInput[],
    steps: RecipeStep[],
    commitMessage: string
  ) => void;
}

const GOALS: { key: Goal; label: string }[] = [
  { key: "balanced", label: "Balanced Healthier" },
  { key: "higher_protein", label: "Higher Protein" },
  { key: "lower_calorie", label: "Lower Calorie" },
];

export function HealthierTweaksPanel({
  dishId,
  version,
  existingBranches,
  onSavedNewVersion,
  onCustomizeInEditor,
}: Props) {
  const [goal, setGoal] = useState<Goal>("balanced");
  const [proposal, setProposal] = useState<TweakProposal | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [selectedMap, setSelectedMap] = useState<Record<number, string>>({});
  const [branchName, setBranchName] = useState("healthier");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api
      .suggestTweaks(version.id, goal)
      .then((res) => {
        if (!active) return;
        setProposal(res);
        const defaults: Record<number, string> = {};
        for (const sug of res.suggestions || []) {
          if (sug.options.length > 0) {
            defaults[sug.source_sort_order] = sug.options[0].id;
          }
        }
        setSelectedMap(defaults);

        const existingNames = new Set(existingBranches.map((b) => b.name.toLowerCase()));
        let candidate = res.suggested_branch_name || "healthier";
        let suffix = 2;
        while (existingNames.has(candidate.toLowerCase())) {
          candidate = `${res.suggested_branch_name}-${suffix}`;
          suffix++;
        }
        setBranchName(candidate);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load suggestions");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [version.id, goal, existingBranches]);

  const selectedOptions = useMemo(() => {
    if (!proposal) return [] as Array<{ sortOrder: number; original: string; option: SwapOption }>;
    const list: Array<{ sortOrder: number; original: string; option: SwapOption }> = [];
    for (const sug of proposal.suggestions || []) {
      const chosenId = selectedMap[sug.source_sort_order];
      if (!chosenId) continue;
      const opt = sug.options.find((o) => o.id === chosenId);
      if (opt) {
        list.push({
          sortOrder: sug.source_sort_order,
          original: sug.original_display_name,
          option: opt,
        });
      }
    }
    return list;
  }, [proposal, selectedMap]);

  const combinedDelta = useMemo(() => {
    return selectedOptions.reduce(
      (acc, item) => ({
        kcal: acc.kcal + item.option.delta_kcal_per_serving,
        protein: acc.protein + item.option.delta_protein_per_serving,
        fat: acc.fat + item.option.delta_fat_per_serving,
        cost: acc.cost + item.option.delta_cost_per_serving_inr,
      }),
      { kcal: 0, protein: 0, fat: 0, cost: 0 }
    );
  }, [selectedOptions]);

  function buildTweakedRecipe() {
    const byOrder = new Map<number, SwapOption>();
    for (const s of selectedOptions) {
      byOrder.set(s.sortOrder, s.option);
    }

    const nextIngredients: IngredientInput[] = [];
    for (const vi of version.ingredients || []) {
      const swap = byOrder.get(vi.sort_order);
      if (!swap) {
        nextIngredients.push({
          ingredient_id: vi.ingredient_id,
          display_name: vi.display_name,
          quantity: vi.quantity,
          unit: vi.unit,
        });
      } else {
        for (const rep of swap.replacements) {
          nextIngredients.push({
            ingredient_id: rep.ingredient_id,
            display_name: rep.display_name,
            quantity: rep.quantity,
            unit: rep.unit,
          });
        }
      }
    }

    const nextSteps: RecipeStep[] = (version.steps || []).map((st) => ({ ...st }));
    for (const sel of selectedOptions) {
      if (sel.option.technique_tip) {
        nextSteps.push({
          order: nextSteps.length + 1,
          instruction: `[Swap Tip · ${sel.option.label}] ${sel.option.technique_tip}`,
        });
      }
    }

    const commitMessage =
      selectedOptions.length > 0
        ? `Healthier swaps: ${selectedOptions.map((s) => s.option.label).join(" + ")}`
        : "Healthier recipe variation";

    return { ingredients: nextIngredients, steps: nextSteps, commitMessage };
  }

  async function handleForkAndSave() {
    if (selectedOptions.length === 0) {
      setError("Select at least one alternative swap below first.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const cleanBranch = branchName.trim().toLowerCase() || "healthier";
      const { ingredients, steps, commitMessage } = buildTweakedRecipe();
      const existing = existingBranches.find((b) => b.name.toLowerCase() === cleanBranch);
      const targetBranch = existing
        ? existing
        : await api.createBranch(dishId, cleanBranch, version.id);

      const created = await api.createVersion(dishId, {
        branch_id: targetBranch.id,
        commit_message: commitMessage,
        servings: version.servings,
        steps,
        ingredients,
      });
      await onSavedNewVersion(targetBranch.id, created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save healthier branch");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
      <div className="panel">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            marginBottom: "0.75rem",
          }}
        >
          <div>
            <h2 className="panel-title" style={{ marginBottom: "0.2rem" }}>
              Taste-Preserving Healthier Swaps
            </h2>
            <p style={{ fontSize: "0.88rem", color: "var(--ink-secondary)" }}>
              Choose which alternatives to apply per ingredient — your original{" "}
              <span className="mono">{version.version_label}</span> stays untouched.
            </p>
          </div>
          {proposal && (
            <span className="badge badge-perfected">
              {proposal.source === "gemini" ? "Gemini Chef" : "Culinary Engine"}
            </span>
          )}
        </div>

        <div className="chip-group">
          {GOALS.map((g) => (
            <button
              key={g.key}
              type="button"
              id={`tweak-goal-${g.key}`}
              className={`chip ${goal === g.key ? "active" : ""}`}
              onClick={() => setGoal(g.key)}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="empty-state">Analyzing ingredients &amp; calculating macro swaps...</div>
      ) : !proposal || proposal.suggestions.length === 0 ? (
        <div className="empty-state">
          This version is already super lean — no obvious heavy swaps detected.
        </div>
      ) : (
        <>
          {/* Live Combined Impact Bar */}
          <div className="macro-strip" style={{ background: "var(--herb-soft)", borderColor: "var(--herb)" }}>
            <div className="macro-box">
              <span className="metric-label">Selected Swaps</span>
              <span className="macro-box-num" style={{ color: "var(--herb)" }}>
                {selectedOptions.length} / {proposal.suggestions.length}
              </span>
            </div>
            <div className="macro-box">
              <span className="metric-label">New Kcal / Srv</span>
              <span className="macro-box-num">
                {Math.round(version.per_serving_macros.kcal + combinedDelta.kcal)}{" "}
                <span style={{ fontSize: "0.85rem", color: combinedDelta.kcal <= 0 ? "var(--herb)" : "var(--crimson)" }}>
                  ({combinedDelta.kcal > 0 ? "+" : ""}{Math.round(combinedDelta.kcal)})
                </span>
              </span>
            </div>
            <div className="macro-box">
              <span className="metric-label">New Protein / Srv</span>
              <span className="macro-box-num" style={{ color: "var(--herb)" }}>
                {(version.per_serving_macros.protein_g + combinedDelta.protein).toFixed(1)}g{" "}
                <span style={{ fontSize: "0.85rem" }}>
                  ({combinedDelta.protein >= 0 ? "+" : ""}{combinedDelta.protein.toFixed(1)}g)
                </span>
              </span>
            </div>
            <div className="macro-box">
              <span className="metric-label">New Fat / Srv</span>
              <span className="macro-box-num">
                {Math.max(0, version.per_serving_macros.fat_g + combinedDelta.fat).toFixed(1)}g
              </span>
            </div>
            <div className="macro-box">
              <span className="metric-label">New Cost / Plate</span>
              <span className="macro-box-num" style={{ color: "var(--terracotta)" }}>
                ₹{Math.max(0, Math.round(version.cost_per_serving_inr + combinedDelta.cost))}
              </span>
            </div>
          </div>

          {/* Per-Ingredient Selectable Options */}
          <div style={{ display: "grid", gap: "1rem" }}>
            {proposal.suggestions.map((sug) => {
              const chosenId = selectedMap[sug.source_sort_order] || "";
              return (
                <div key={sug.source_sort_order} className="panel">
                  <h3 style={{ fontSize: "1.02rem", fontWeight: 700, marginBottom: "0.7rem" }}>
                    {sug.original_display_name}{" "}
                    <span className="mono" style={{ fontSize: "0.82rem", color: "var(--ink-muted)", fontWeight: 500 }}>
                      ({sug.original_quantity} {sug.original_unit} · {sug.original_grams}g)
                    </span>
                  </h3>

                  <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.65rem",
                        padding: "0.6rem 0.85rem",
                        borderRadius: "var(--radius-sm)",
                        border: `1px solid ${chosenId === "" ? "var(--ink-primary)" : "var(--border-soft)"}`,
                        background: chosenId === "" ? "var(--bg-subtle)" : "var(--bg-parchment)",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="radio"
                        name={`swap-${sug.source_sort_order}`}
                        checked={chosenId === ""}
                        onChange={() =>
                          setSelectedMap((prev) => ({ ...prev, [sug.source_sort_order]: "" }))
                        }
                      />
                      <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>Keep Original</span>
                    </label>

                    {sug.options.map((opt) => {
                      const selected = chosenId === opt.id;
                      return (
                        <label
                          key={opt.id}
                          style={{
                            display: "flex",
                            alignItems: "flex-start",
                            gap: "0.65rem",
                            padding: "0.75rem 0.85rem",
                            borderRadius: "var(--radius-sm)",
                            border: `1px solid ${selected ? "var(--herb)" : "var(--border-soft)"}`,
                            background: selected ? "var(--herb-soft)" : "var(--bg-parchment)",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="radio"
                            name={`swap-${sug.source_sort_order}`}
                            checked={selected}
                            onChange={() =>
                              setSelectedMap((prev) => ({
                                ...prev,
                                [sug.source_sort_order]: opt.id,
                              }))
                            }
                            style={{ marginTop: "0.22rem" }}
                          />
                          <div style={{ flex: 1 }}>
                            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0.4rem" }}>
                              <strong style={{ fontSize: "0.94rem" }}>{opt.label}</strong>
                              <span className="mono" style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--herb)" }}>
                                {opt.delta_kcal_per_serving > 0 ? "+" : ""}
                                {Math.round(opt.delta_kcal_per_serving)} kcal ·{" "}
                                {opt.delta_protein_per_serving >= 0 ? "+" : ""}
                                {opt.delta_protein_per_serving.toFixed(1)}g P ·{" "}
                                {opt.delta_fat_per_serving > 0 ? "+" : ""}
                                {opt.delta_fat_per_serving.toFixed(1)}g F ·{" "}
                                {opt.delta_cost_per_serving_inr >= 0 ? "+" : "-"}₹
                                {Math.abs(Math.round(opt.delta_cost_per_serving_inr))}
                              </span>
                            </div>
                            <div className="mono" style={{ fontSize: "0.8rem", color: "var(--ink-secondary)", margin: "0.2rem 0" }}>
                              {opt.replacements
                                .map((r) => `${r.quantity}${r.unit} ${r.display_name}`)
                                .join("  +  ")}
                            </div>
                            <div style={{ fontSize: "0.84rem", color: "var(--ink-secondary)" }}>
                              <strong>Chef tip:</strong> {opt.technique_tip}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Save Selected Bar */}
          <div
            className="panel"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.75rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", flex: 1, minWidth: 220 }}>
              <span className="mono" style={{ fontSize: "0.82rem", color: "var(--ink-muted)" }}>
                branch:
              </span>
              <input
                id="healthier-branch-name"
                className="input mono"
                style={{ maxWidth: 240 }}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
              />
            </div>

            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button
                type="button"
                id="customize-selected-tweaks-btn"
                className="btn btn-secondary"
                onClick={() => {
                  const { ingredients, steps, commitMessage } = buildTweakedRecipe();
                  onCustomizeInEditor(ingredients, steps, commitMessage);
                }}
              >
                Customize in Editor
              </button>
              <button
                type="button"
                id="save-healthier-branch-btn"
                className="btn btn-herb"
                onClick={handleForkAndSave}
                disabled={saving}
              >
                {saving ? "Saving..." : "Fork & Save Selected Tweaks"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
