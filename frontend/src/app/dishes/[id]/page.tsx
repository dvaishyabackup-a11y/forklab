"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import type {
  CookLog,
  Dish,
  Ingredient,
  IngredientInput,
  RecipeSummary,
  RecipeVersion,
  VersionDiff,
} from "@/lib/types";
import { HealthierTweaksPanel } from "@/components/HealthierTweaksPanel";

export default function DishLabPage() {
  const params = useParams<{ id: string }>();
  const dishId = params.id;

  const [dish, setDish] = useState<Dish | null>(null);
  const [versions, setVersions] = useState<RecipeVersion[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>("");
  const [selectedVersionId, setSelectedVersionId] = useState<string>("");
  const [activeVersion, setActiveVersion] = useState<RecipeVersion | null>(null);
  const [scaleServings, setScaleServings] = useState<number>(2);
  const [cookLogs, setCookLogs] = useState<CookLog[]>([]);
  const [tab, setTab] = useState<"recipe" | "healthier" | "commit" | "diff">("recipe");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Fork branch state
  const [forkOpen, setForkOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");

  // 1-tap log meal state
  const [logSlot, setLogSlot] = useState<"breakfast" | "lunch" | "dinner" | "snack">("lunch");
  const [logServings, setLogServings] = useState(1);

  // Post-cook tasting log form
  const [rating, setRating] = useState(8.5);
  const [tasteNote, setTasteNote] = useState("");
  const [flavorSalt, setFlavorSalt] = useState(7);
  const [flavorSpice, setFlavorSpice] = useState(7);
  const [flavorAcid, setFlavorAcid] = useState(7);

  // Tweak & Commit editor state
  const [editCommitMsg, setEditCommitMsg] = useState("");
  const [editLabel, setEditLabel] = useState("");
  const [editServings, setEditServings] = useState(2);
  const [editSteps, setEditSteps] = useState("");
  const [editItems, setEditItems] = useState<IngredientInput[]>([]);
  const [ingSearch, setIngSearch] = useState("");
  const [ingResults, setIngResults] = useState<Ingredient[]>([]);
  const [livePreview, setLivePreview] = useState<RecipeSummary | null>(null);

  // Git Diff state
  const [diffFromId, setDiffFromId] = useState("");
  const [diffToId, setDiffToId] = useState("");
  const [diffResult, setDiffResult] = useState<VersionDiff | null>(null);

  const loadDish = useCallback(async () => {
    if (!dishId) return;
    try {
      const res = await api.getDish(dishId);
      setDish(res.dish);
      setVersions(res.versions || []);

      const defaultBranch =
        res.dish.branches?.find((b) => b.id === res.dish.default_branch_id) ||
        res.dish.branches?.[0];

      if (defaultBranch && !selectedBranchId) {
        setSelectedBranchId(defaultBranch.id);
        if (defaultBranch.head_version_id) {
          setSelectedVersionId(defaultBranch.head_version_id);
        }
      }
      if (res.versions && res.versions.length >= 2) {
        setDiffFromId((prev) => prev || res.versions[res.versions.length - 1].id);
        setDiffToId((prev) => prev || res.versions[0].id);
      } else if (res.versions && res.versions.length === 1) {
        setDiffFromId((prev) => prev || res.versions[0].id);
        setDiffToId((prev) => prev || res.versions[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dish");
    }
  }, [dishId, selectedBranchId]);

  useEffect(() => {
    loadDish();
  }, [loadDish]);

  useEffect(() => {
    if (!selectedVersionId) return;
    let active = true;
    Promise.all([
      api.getVersion(selectedVersionId),
      api.listCookLogs(selectedVersionId),
    ])
      .then(([ver, logsRes]) => {
        if (!active) return;
        setActiveVersion(ver);
        setScaleServings(ver.servings);
        setCookLogs(logsRes.cook_logs || []);

        // Seed Tweak & Commit editor from active version
        setEditServings(ver.servings);
        setEditSteps(
          (ver.steps || [])
            .map((s) => `${s.order}. ${s.instruction}`)
            .join("\n")
        );
        setEditItems(
          (ver.ingredients || []).map((vi) => ({
            ingredient_id: vi.ingredient_id,
            display_name: vi.display_name,
            quantity: vi.quantity,
            unit: vi.unit,
          }))
        );
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load version");
      });

    return () => {
      active = false;
    };
  }, [selectedVersionId]);

  // Live ingredient autocomplete inside Tweak & Commit tab
  useEffect(() => {
    if (tab !== "commit") return;
    let active = true;
    api
      .searchIngredients(ingSearch, 10)
      .then((res) => {
        if (active) setIngResults(res.ingredients || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, ingSearch]);

  // Live dry-run macro & cost preview inside Tweak & Commit tab
  useEffect(() => {
    if (tab !== "commit" || editItems.length === 0) return;
    const t = setTimeout(() => {
      api
        .previewRecipe(editServings, editItems)
        .then((res) => setLivePreview(res.summary))
        .catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [tab, editServings, editItems]);

  // Load Git Diff whenever diffFromId / diffToId changes
  useEffect(() => {
    if (tab !== "diff" || !dishId || !diffFromId || !diffToId) return;
    let active = true;
    api
      .diffVersions(dishId, diffFromId, diffToId)
      .then((res) => {
        if (active) setDiffResult(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, dishId, diffFromId, diffToId]);

  const branchVersions = useMemo(
    () => versions.filter((v) => v.branch_id === selectedBranchId),
    [versions, selectedBranchId]
  );

  async function handleScale(target: number) {
    if (!selectedVersionId || target <= 0) return;
    setScaleServings(target);
    try {
      const scaled = await api.getVersion(selectedVersionId, target);
      setActiveVersion(scaled);
    } catch {}
  }

  async function handleForkBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!dish || !newBranchName.trim()) return;
    setError("");
    try {
      const branch = await api.createBranch(dish.id, newBranchName.trim(), selectedVersionId || undefined);
      setNewBranchName("");
      setForkOpen(false);
      await loadDish();
      setSelectedBranchId(branch.id);
      setNotice(`Forked branch "${branch.name}" — tweak ingredients and commit your first variation!`);
      setTab("commit");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fork branch");
    }
  }

  async function handleCommitVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!dish || !selectedBranchId) return;
    setError("");
    try {
      const steps = editSteps
        .split("\n")
        .map((line) => line.replace(/^\d+[\.\)]\s*/, "").trim())
        .filter(Boolean)
        .map((instruction, i) => ({ order: i + 1, instruction }));

      const created = await api.createVersion(dish.id, {
        branch_id: selectedBranchId,
        version_label: editLabel.trim() || undefined,
        commit_message: editCommitMsg.trim() || "Recipe tweak",
        servings: editServings,
        steps,
        ingredients: editItems,
      });

      setEditCommitMsg("");
      setEditLabel("");
      await loadDish();
      setDiffFromId(selectedVersionId);
      setDiffToId(created.id);
      setSelectedVersionId(created.id);
      setNotice(`Committed ${created.version_label}! Switched to Git Diff so you can inspect the impact.`);
      setTab("diff");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to commit version");
    }
  }

  async function handleLogMealToday() {
    if (!activeVersion) return;
    setError("");
    try {
      const logged = await api.logMeal({
        version_id: activeVersion.id,
        meal_slot: logSlot,
        servings: logServings,
      });
      setNotice(
        `Logged ${logged.label} (${logged.servings} srv · ${Math.round(
          logged.snapshot_macros.kcal
        )} kcal · ${logged.snapshot_macros.protein_g}g P) to Today's Macros!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log meal");
    }
  }

  async function handleAddCookLog(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVersionId) return;
    try {
      const created = await api.createCookLog(selectedVersionId, {
        rating,
        notes: tasteNote,
        flavor_profile: { salt: flavorSalt, spice: flavorSpice, acid: flavorAcid },
      });
      setCookLogs((prev) => [created, ...prev]);
      setTasteNote("");
      setNotice("Saved post-cook tasting note.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save tasting note");
    }
  }

  if (!dish) {
    return (
      <div className="empty-state">
        {error ? <div className="alert alert-error">{error}</div> : "Loading dish lab..."}
      </div>
    );
  }

  return (
    <section>
      <div style={{ marginBottom: "0.75rem" }}>
        <Link href="/" style={{ fontSize: "0.86rem", color: "var(--ink-secondary)" }}>
          ← Back to Kitchen Library
        </Link>
      </div>

      <div className="page-header" style={{ marginBottom: "1.25rem" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", marginBottom: "0.35rem" }}>
            <span className={`badge badge-${dish.status}`}>{dish.status.replace("_", " ")}</span>
            {dish.source_url && (
              <a
                href={dish.source_url}
                target="_blank"
                rel="noreferrer"
                className="mono"
                style={{ fontSize: "0.78rem", color: "var(--terracotta)" }}
              >
                Source Reel ↗
              </a>
            )}
          </div>
          <h1 className="page-title">{dish.title}</h1>
          {dish.description && <p className="page-subtitle">{dish.description}</p>}
        </div>

        {/* Branch Switcher + Fork Button */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
          <select
            id="branch-selector"
            className="select mono"
            style={{ width: "auto" }}
            value={selectedBranchId}
            onChange={(e) => {
              const bId = e.target.value;
              setSelectedBranchId(bId);
              const b = dish.branches?.find((x) => x.id === bId);
              if (b?.head_version_id) setSelectedVersionId(b.head_version_id);
            }}
          >
            {(dish.branches || []).map((b) => (
              <option key={b.id} value={b.id}>
                branch: {b.name}
              </option>
            ))}
          </select>

          <select
            id="version-selector"
            className="select mono"
            style={{ width: "auto" }}
            value={selectedVersionId}
            onChange={(e) => setSelectedVersionId(e.target.value)}
          >
            {(branchVersions.length > 0 ? branchVersions : versions).map((v) => (
              <option key={v.id} value={v.id}>
                {v.version_label} — {v.commit_message || "commit"}
              </option>
            ))}
          </select>

          <button
            type="button"
            id="fork-branch-btn"
            className="btn btn-secondary"
            onClick={() => setForkOpen((o) => !o)}
          >
            Fork Branch
          </button>
        </div>
      </div>

      {forkOpen && (
        <form
          onSubmit={handleForkBranch}
          className="surface"
          style={{
            padding: "0.9rem 1rem",
            marginBottom: "1rem",
            display: "flex",
            flexWrap: "wrap",
            gap: "0.6rem",
            alignItems: "center",
          }}
        >
          <span className="mono" style={{ fontSize: "0.84rem" }}>
            git checkout -b
          </span>
          <input
            id="new-branch-name-input"
            className="input mono"
            style={{ maxWidth: 260 }}
            placeholder="high-protein / cafe-menu / spicy"
            value={newBranchName}
            onChange={(e) => setNewBranchName(e.target.value)}
            required
          />
          <button type="submit" id="confirm-fork-branch" className="btn btn-primary btn-sm">
            Create Branch
          </button>
        </form>
      )}

      {notice && (
        <div className="alert alert-success" style={{ display: "flex", justifyContent: "space-between" }}>
          <span>{notice}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      )}
      {error && <div className="alert alert-error">{error}</div>}

      {/* Macro & Cost Strip + 1-Tap Meal Logger */}
      {activeVersion && (
        <div className="macro-strip">
          <div className="macro-box">
            <span className="metric-label">Calories / Srv</span>
            <span className="macro-box-num">{Math.round(activeVersion.per_serving_macros.kcal)}</span>
          </div>
          <div className="macro-box">
            <span className="metric-label">Protein</span>
            <span className="macro-box-num" style={{ color: "var(--herb)" }}>
              {activeVersion.per_serving_macros.protein_g.toFixed(1)}g
            </span>
          </div>
          <div className="macro-box">
            <span className="metric-label">Carbs</span>
            <span className="macro-box-num">{activeVersion.per_serving_macros.carbs_g.toFixed(1)}g</span>
          </div>
          <div className="macro-box">
            <span className="metric-label">Fat</span>
            <span className="macro-box-num">{activeVersion.per_serving_macros.fat_g.toFixed(1)}g</span>
          </div>
          <div className="macro-box">
            <span className="metric-label">Cost / Plate</span>
            <span className="macro-box-num" style={{ color: "var(--terracotta)" }}>
              ₹{activeVersion.cost_per_serving_inr.toFixed(0)}
            </span>
          </div>

          <div
            style={{
              gridColumn: "span 2",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: "0.45rem",
            }}
          >
            <select
              className="select"
              style={{ width: "auto", padding: "0.42rem 0.6rem" }}
              value={logSlot}
              onChange={(e) =>
                setLogSlot(e.target.value as "breakfast" | "lunch" | "dinner" | "snack")
              }
            >
              <option value="breakfast">Breakfast</option>
              <option value="lunch">Lunch</option>
              <option value="dinner">Dinner</option>
              <option value="snack">Snack</option>
            </select>
            <input
              type="number"
              step={0.5}
              min={0.5}
              className="input mono"
              style={{ width: 68, padding: "0.42rem 0.55rem" }}
              value={logServings}
              onChange={(e) => setLogServings(Number(e.target.value) || 1)}
              aria-label="Servings eaten"
            />
            <button
              type="button"
              id="log-meal-today-btn"
              className="btn btn-herb"
              onClick={handleLogMealToday}
            >
              Log Meal Today
            </button>
          </div>
        </div>
      )}

      {/* Workspace Tabs */}
      <div className="tabs">
        <button
          type="button"
          id="tab-recipe"
          className={`tab-btn ${tab === "recipe" ? "active" : ""}`}
          onClick={() => setTab("recipe")}
        >
          Recipe &amp; Tasting Notes
        </button>
        <button
          type="button"
          id="tab-healthier"
          className={`tab-btn ${tab === "healthier" ? "active" : ""}`}
          onClick={() => setTab("healthier")}
        >
          Healthier Swaps
        </button>
        <button
          type="button"
          id="tab-commit"
          className={`tab-btn ${tab === "commit" ? "active" : ""}`}
          onClick={() => setTab("commit")}
        >
          Tweak &amp; Commit
        </button>
        <button
          type="button"
          id="tab-diff"
          className={`tab-btn ${tab === "diff" ? "active" : ""}`}
          onClick={() => setTab("diff")}
        >
          Git Diff ({versions.length} {versions.length === 1 ? "commit" : "commits"})
        </button>
      </div>

      {/* TAB: HEALTHIER SWAPS */}
      {tab === "healthier" && activeVersion && (
        <HealthierTweaksPanel
          dishId={dish.id}
          version={activeVersion}
          existingBranches={dish.branches || []}
          onSavedNewVersion={async (branchId, newVersionId) => {
            const prevId = selectedVersionId;
            await loadDish();
            setSelectedBranchId(branchId);
            setDiffFromId(prevId);
            setDiffToId(newVersionId);
            setSelectedVersionId(newVersionId);
            setNotice("Saved selected healthier tweaks to a new branch — inspect the Git Diff below!");
            setTab("diff");
          }}
          onCustomizeInEditor={(ingredients, steps, msg) => {
            setEditItems(ingredients);
            setEditSteps(steps.map((s) => `${s.order}. ${s.instruction}`).join("\n"));
            setEditCommitMsg(msg);
            setTab("commit");
          }}
        />
      )}

      {/* TAB 1: RECIPE VIEW + SERVING SCALER + POST-COOK TASTING LOG */}
      {tab === "recipe" && activeVersion && (
        <div className="two-col">
          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div className="panel">
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.5rem",
                  marginBottom: "0.85rem",
                }}
              >
                <h2 className="panel-title" style={{ marginBottom: 0 }}>
                  Ingredients ({activeVersion.version_label})
                </h2>
                <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>Servings:</span>
                  {[1, 2, 4, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`chip ${scaleServings === n ? "active" : ""}`}
                      style={{ padding: "0.2rem 0.55rem", fontSize: "0.78rem" }}
                      onClick={() => handleScale(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <table className="ing-table">
                <tbody>
                  {(activeVersion.ingredients || []).map((ing, idx) => (
                    <tr key={ing.id || idx}>
                      <td style={{ fontWeight: 500 }}>
                        {ing.display_name}
                        {ing.confidence !== "exact" && (
                          <span
                            className="badge badge-review"
                            style={{ marginLeft: "0.45rem", fontSize: "0.68rem" }}
                          >
                            {ing.confidence.replace("_", " ")}
                          </span>
                        )}
                      </td>
                      <td className="mono" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {ing.quantity} {ing.unit}
                      </td>
                      <td
                        className="mono"
                        style={{
                          textAlign: "right",
                          color: "var(--ink-muted)",
                          fontSize: "0.82rem",
                          width: 78,
                        }}
                      >
                        {ing.resolved_grams}g
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="panel">
              <h2 className="panel-title">Method</h2>
              <ol className="step-list">
                {(activeVersion.steps || []).map((step) => (
                  <li key={step.order} className="step-item">
                    <span className="step-num">{step.order}</span>
                    <span>{step.instruction}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          {/* Post-Cook Tasting Notes */}
          <div className="panel">
            <h2 className="panel-title">Post-Cook Tasting Notes</h2>
            <form onSubmit={handleAddCookLog} style={{ marginBottom: "1.25rem" }}>
              <div className="field">
                <label htmlFor="rating-slider">Overall Score: {rating.toFixed(1)} / 10</label>
                <input
                  id="rating-slider"
                  type="range"
                  min={1}
                  max={10}
                  step={0.5}
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, 1fr)",
                  gap: "0.6rem",
                  marginBottom: "0.75rem",
                }}
              >
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Salt ({flavorSalt})</label>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={flavorSalt}
                    onChange={(e) => setFlavorSalt(Number(e.target.value))}
                  />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Spice ({flavorSpice})</label>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={flavorSpice}
                    onChange={(e) => setFlavorSpice(Number(e.target.value))}
                  />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Acidity ({flavorAcid})</label>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={flavorAcid}
                    onChange={(e) => setFlavorAcid(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="taste-note-input">What should change in the next commit?</label>
                <textarea
                  id="taste-note-input"
                  className="textarea"
                  rows={2}
                  placeholder="e.g. Char onions 4 mins longer; cut butter by half"
                  value={tasteNote}
                  onChange={(e) => setTasteNote(e.target.value)}
                />
              </div>

              <button type="submit" id="save-cook-log-btn" className="btn btn-secondary btn-sm">
                Save Tasting Note
              </button>
            </form>

            {cookLogs.length === 0 ? (
              <p style={{ fontSize: "0.86rem", color: "var(--ink-muted)" }}>
                No cook notes yet for {activeVersion.version_label}.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                {cookLogs.map((cl) => (
                  <div
                    key={cl.id}
                    style={{
                      padding: "0.75rem",
                      borderRadius: "var(--radius-sm)",
                      background: "var(--bg-subtle)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        marginBottom: "0.25rem",
                      }}
                    >
                      <strong className="mono" style={{ color: "var(--saffron)" }}>
                        ★ {cl.rating.toFixed(1)} / 10
                      </strong>
                      <span className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                        {new Date(cl.cooked_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p style={{ fontSize: "0.88rem" }}>{cl.notes || "No note"}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TWEAK & COMMIT */}
      {tab === "commit" && (
        <form onSubmit={handleCommitVersion} className="panel">
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.75rem",
              marginBottom: "1rem",
            }}
          >
            <h2 className="panel-title" style={{ marginBottom: 0 }}>
              Commit a New Immutable Version
            </h2>
            {livePreview && (
              <span className="mono" style={{ fontSize: "0.84rem", color: "var(--herb)" }}>
                Live preview: {Math.round(livePreview.per_serving_macros.kcal)} kcal ·{" "}
                {livePreview.per_serving_macros.protein_g}g P · ₹
                {livePreview.cost_per_serving_inr.toFixed(0)}/plate
              </span>
            )}
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "2fr 1fr 0.7fr",
              gap: "0.75rem",
              marginBottom: "0.75rem",
            }}
          >
            <div className="field">
              <label htmlFor="commit-msg-input">Commit Message</label>
              <input
                id="commit-msg-input"
                className="input"
                placeholder="e.g. Swap heavy cream for hung curd & boost paneer"
                value={editCommitMsg}
                onChange={(e) => setEditCommitMsg(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="commit-label-input">Version Label (optional)</label>
              <input
                id="commit-label-input"
                className="input mono"
                placeholder="e.g. v2.0"
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="commit-servings-input">Servings</label>
              <input
                id="commit-servings-input"
                type="number"
                step={0.5}
                min={0.5}
                className="input mono"
                value={editServings}
                onChange={(e) => setEditServings(Number(e.target.value) || 1)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="commit-ing-search">Search &amp; Add Ingredient</label>
            <input
              id="commit-ing-search"
              className="input"
              placeholder="Type low fat paneer, hung curd, soya chunks, olive oil..."
              value={ingSearch}
              onChange={(e) => setIngSearch(e.target.value)}
            />
            <div className="chip-group" style={{ marginTop: "0.45rem" }}>
              {ingResults.slice(0, 6).map((ing) => (
                <button
                  key={ing.id}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setEditItems((prev) => [
                      ...prev,
                      {
                        ingredient_id: ing.id,
                        display_name: ing.name,
                        quantity: 100,
                        unit: "g",
                      },
                    ]);
                    setIngSearch("");
                  }}
                >
                  + {ing.name}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: "1rem" }}>
            {editItems.map((item, idx) => (
              <div
                key={`${item.display_name}-${idx}`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1.8fr 0.7fr 0.7fr auto",
                  gap: "0.5rem",
                  marginBottom: "0.45rem",
                  alignItems: "center",
                }}
              >
                <span style={{ fontWeight: 500, fontSize: "0.9rem" }}>{item.display_name}</span>
                <input
                  type="number"
                  step="any"
                  className="input mono"
                  value={item.quantity}
                  onChange={(e) => {
                    const q = Number(e.target.value) || 0;
                    setEditItems((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, quantity: q } : it))
                    );
                  }}
                />
                <input
                  className="input mono"
                  value={item.unit}
                  onChange={(e) => {
                    const u = e.target.value;
                    setEditItems((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, unit: u } : it))
                    );
                  }}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setEditItems((prev) => prev.filter((_, i) => i !== idx))}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="field">
            <label htmlFor="commit-steps-input">Steps</label>
            <textarea
              id="commit-steps-input"
              className="textarea"
              rows={5}
              value={editSteps}
              onChange={(e) => setEditSteps(e.target.value)}
            />
          </div>

          <button type="submit" id="commit-version-btn" className="btn btn-primary">
            Commit Version &amp; View Diff
          </button>
        </form>
      )}

      {/* TAB 3: GIT DIFF */}
      {tab === "diff" && (
        <div>
          <div
            className="surface"
            style={{
              padding: "0.9rem 1rem",
              marginBottom: "1.25rem",
              display: "flex",
              flexWrap: "wrap",
              gap: "0.75rem",
              alignItems: "center",
            }}
          >
            <span className="mono" style={{ fontSize: "0.85rem", fontWeight: 600 }}>
              git diff
            </span>
            <select
              id="diff-from-select"
              className="select mono"
              style={{ width: "auto" }}
              value={diffFromId}
              onChange={(e) => setDiffFromId(e.target.value)}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  from {v.version_label} ({v.commit_message})
                </option>
              ))}
            </select>
            <span>→</span>
            <select
              id="diff-to-select"
              className="select mono"
              style={{ width: "auto" }}
              value={diffToId}
              onChange={(e) => setDiffToId(e.target.value)}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  to {v.version_label} ({v.commit_message})
                </option>
              ))}
            </select>
          </div>

          {diffResult && (
            <>
              <div className="diff-impact-grid">
                {[
                  { label: "Calories / Srv", d: diffResult.per_serving_impact.kcal, unit: " kcal", goodDown: true },
                  { label: "Protein / Srv", d: diffResult.per_serving_impact.protein_g, unit: "g", goodDown: false },
                  { label: "Fat / Srv", d: diffResult.per_serving_impact.fat_g, unit: "g", goodDown: true },
                  { label: "Cost / Plate", d: diffResult.per_serving_impact.cost_inr, unit: "₹", goodDown: true, prefix: "₹" },
                ].map((m) => {
                  const improved = m.goodDown ? m.d.delta <= 0 : m.d.delta >= 0;
                  const sign = m.d.delta > 0 ? "+" : "";
                  return (
                    <div key={m.label} className="diff-impact-card">
                      <div className="metric-label">{m.label}</div>
                      <div className="mono" style={{ fontSize: "0.85rem", color: "var(--ink-muted)", margin: "0.25rem 0" }}>
                        {m.prefix || ""}{m.d.from} → {m.prefix || ""}{m.d.to}
                      </div>
                      <div className={`mono ${improved ? "delta-pos" : "delta-neg"}`}>
                        {sign}{m.d.delta}{m.prefix ? "" : m.unit} ({sign}{m.d.percent_change}%)
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="two-col">
                <div className="panel">
                  <h3 className="panel-title">Ingredient Diff</h3>
                  {diffResult.ingredients.map((ing, i) => (
                    <div key={i} className={`diff-row diff-${ing.status}`}>
                      <span>
                        <strong className="mono" style={{ marginRight: "0.45rem" }}>
                          {ing.status === "added"
                            ? "+"
                            : ing.status === "removed"
                            ? "-"
                            : ing.status === "modified"
                            ? "~"
                            : " "}
                        </strong>
                        {ing.display_name}
                      </span>
                      <span className="mono" style={{ fontSize: "0.82rem" }}>
                        {ing.status === "modified"
                          ? `${ing.from_grams}g → ${ing.to_grams}g (${ing.delta_grams > 0 ? "+" : ""}${ing.delta_grams}g)`
                          : ing.status === "added"
                          ? `+${ing.to_grams}g`
                          : ing.status === "removed"
                          ? `-${ing.from_grams}g`
                          : `${ing.to_grams}g`}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="panel">
                  <h3 className="panel-title">Method Diff</h3>
                  {diffResult.steps.map((st) => (
                    <div key={st.order} className={`diff-row diff-${st.status}`} style={{ display: "block" }}>
                      <div className="mono" style={{ fontSize: "0.76rem", marginBottom: "0.2rem" }}>
                        Step {st.order} · {st.status}
                      </div>
                      {st.status === "modified" ? (
                        <div>
                          <div style={{ textDecoration: "line-through", opacity: 0.7 }}>
                            {st.from_instruction}
                          </div>
                          <div style={{ fontWeight: 600 }}>{st.to_instruction}</div>
                        </div>
                      ) : (
                        <div>{st.to_instruction || st.from_instruction}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
