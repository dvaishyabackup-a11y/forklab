"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { DailySummary } from "@/lib/types";

const QUICK_PRESETS = [
  { label: "2 Boiled Eggs", slot: "breakfast", kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5, cost: 15 },
  { label: "1 Scoop Whey Isolate", slot: "snack", kcal: 111, protein_g: 24.6, carbs_g: 1.2, fat_g: 0.6, cost: 84 },
  { label: "1 Katori Plain Dahi", slot: "lunch", kcal: 92, protein_g: 5.3, carbs_g: 7.1, fat_g: 5.0, cost: 14 },
  { label: "Eating Out Estimate", slot: "dinner", kcal: 650, protein_g: 24, carbs_g: 68, fat_g: 28, cost: 280 },
];

export default function TodayMacrosPage() {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingTargets, setEditingTargets] = useState(false);

  // Target edit inputs
  const [tKcal, setTKcal] = useState(2100);
  const [tProtein, setTProtein] = useState(145);
  const [tCarbs, setTCarbs] = useState(220);
  const [tFat, setTFat] = useState(65);

  // Quick-add form
  const [qLabel, setQLabel] = useState("");
  const [qSlot, setQSlot] = useState("snack");
  const [qKcal, setQKcal] = useState(200);
  const [qProtein, setQProtein] = useState(15);
  const [qCarbs, setQCarbs] = useState(20);
  const [qFat, setQFat] = useState(6);
  const [qCost, setQCost] = useState(0);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.getDailySummary(date);
      setSummary(res);
      setTKcal(res.targets.daily_kcal_target);
      setTProtein(res.targets.protein_target_g);
      setTCarbs(res.targets.carbs_target_g);
      setTFat(res.targets.fat_target_g);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load daily macros");
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!qLabel.trim()) return;
    try {
      await api.logMeal({
        log_date: date,
        meal_slot: qSlot,
        servings: 1,
        label: qLabel.trim(),
        macros: { kcal: qKcal, protein_g: qProtein, carbs_g: qCarbs, fat_g: qFat, fiber_g: 0 },
        cost_inr: qCost,
      });
      setQLabel("");
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add entry");
    }
  }

  async function handlePreset(p: (typeof QUICK_PRESETS)[number]) {
    try {
      await api.logMeal({
        log_date: date,
        meal_slot: p.slot,
        servings: 1,
        label: p.label,
        macros: { kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g, fiber_g: 0 },
        cost_inr: p.cost,
      });
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log preset");
    }
  }

  async function handleDelete(logId: string) {
    try {
      await api.deleteMealLog(logId);
      await loadSummary();
    } catch {}
  }

  async function handleSaveTargets(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.updateTargets({
        daily_kcal_target: tKcal,
        protein_target_g: tProtein,
        carbs_target_g: tCarbs,
        fat_target_g: tFat,
      });
      setEditingTargets(false);
      await loadSummary();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save targets");
    }
  }

  const maxTrendKcal = Math.max(
    summary?.targets.daily_kcal_target || 2000,
    ...(summary?.trend_7d.map((d) => d.kcal) || [0])
  );

  return (
    <section>
      <div className="page-header">
        <div>
          <h1 className="page-title">Today&apos;s Macros</h1>
          <p className="page-subtitle">
            Exact snapshots from your ForkLab recipe commits plus 5-second quick-add for everything else.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <input
            id="daily-date-picker"
            type="date"
            className="input mono"
            style={{ width: "auto" }}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <button
            type="button"
            id="edit-targets-btn"
            className="btn btn-secondary"
            onClick={() => setEditingTargets((v) => !v)}
          >
            Edit Targets
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {editingTargets && (
        <form
          onSubmit={handleSaveTargets}
          className="panel"
          style={{ marginBottom: "1.25rem", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "0.75rem", alignItems: "end" }}
        >
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Calories (kcal)</label>
            <input type="number" className="input mono" value={tKcal} onChange={(e) => setTKcal(Number(e.target.value))} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Protein (g)</label>
            <input type="number" className="input mono" value={tProtein} onChange={(e) => setTProtein(Number(e.target.value))} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Carbs (g)</label>
            <input type="number" className="input mono" value={tCarbs} onChange={(e) => setTCarbs(Number(e.target.value))} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label>Fat (g)</label>
            <input type="number" className="input mono" value={tFat} onChange={(e) => setTFat(Number(e.target.value))} />
          </div>
          <button type="submit" id="save-targets-btn" className="btn btn-primary">
            Save Goals
          </button>
        </form>
      )}

      {loading || !summary ? (
        <div className="empty-state">Loading daily summary...</div>
      ) : (
        <div className="two-col">
          {/* Left Column: Progress Bars + Logged Meals */}
          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div className="panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "1rem" }}>
                <h2 className="panel-title" style={{ marginBottom: 0 }}>Daily Allowance</h2>
                <span className="mono" style={{ fontSize: "0.85rem", color: "var(--terracotta)" }}>
                  Today&apos;s Spend: ₹{summary.total_cost_inr.toFixed(0)}
                </span>
              </div>

              <div className="progress-list">
                {[
                  {
                    name: "Calories",
                    cur: summary.consumed.kcal,
                    target: summary.targets.daily_kcal_target,
                    rem: summary.remaining.kcal,
                    unit: " kcal",
                    color: "var(--terracotta)",
                  },
                  {
                    name: "Protein",
                    cur: summary.consumed.protein_g,
                    target: summary.targets.protein_target_g,
                    rem: summary.remaining.protein_g,
                    unit: "g",
                    color: "var(--herb)",
                  },
                  {
                    name: "Carbs",
                    cur: summary.consumed.carbs_g,
                    target: summary.targets.carbs_target_g,
                    rem: summary.remaining.carbs_g,
                    unit: "g",
                    color: "var(--saffron)",
                  },
                  {
                    name: "Fat",
                    cur: summary.consumed.fat_g,
                    target: summary.targets.fat_target_g,
                    rem: summary.remaining.fat_g,
                    unit: "g",
                    color: "#6b5b4d",
                  },
                ].map((bar) => {
                  const pct = bar.target > 0 ? Math.min(100, (bar.cur / bar.target) * 100) : 0;
                  return (
                    <div key={bar.name}>
                      <div className="progress-head">
                        <strong>{bar.name}</strong>
                        <span className="mono">
                          {Math.round(bar.cur)} / {Math.round(bar.target)}{bar.unit}{" "}
                          <span style={{ color: "var(--ink-muted)" }}>
                            ({Math.round(bar.rem)} left)
                          </span>
                        </span>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{ width: `${pct}%`, background: bar.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.85rem" }}>
                <h2 className="panel-title" style={{ marginBottom: 0 }}>
                  Logged Meals ({summary.meals.length})
                </h2>
                <Link href="/" className="btn btn-ghost btn-sm">
                  Find fitting recipes →
                </Link>
              </div>

              {summary.meals.length === 0 ? (
                <p style={{ fontSize: "0.9rem", color: "var(--ink-muted)" }}>
                  Nothing logged for {date} yet. Log from any recipe version or use Quick-Add.
                </p>
              ) : (
                <table className="ing-table">
                  <tbody>
                    {summary.meals.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{m.label}</div>
                          <div className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-muted)" }}>
                            {m.meal_slot} · {m.servings} srv {m.snapshot_cost_inr > 0 ? `· ₹${Math.round(m.snapshot_cost_inr)}` : ""}
                          </div>
                        </td>
                        <td className="mono" style={{ textAlign: "right", fontSize: "0.84rem" }}>
                          <div>{Math.round(m.snapshot_macros.kcal)} kcal</div>
                          <div style={{ color: "var(--herb)" }}>{m.snapshot_macros.protein_g.toFixed(1)}g P</div>
                        </td>
                        <td style={{ textAlign: "right", width: 40 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleDelete(m.id)}
                            aria-label={`Remove ${m.label}`}
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Right Column: Quick-Add + 7-Day Consistency */}
          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <div className="panel">
              <h2 className="panel-title">Quick-Add (Non-Recipe / Eating Out)</h2>

              <div className="chip-group" style={{ marginBottom: "0.9rem" }}>
                {QUICK_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="chip"
                    onClick={() => handlePreset(p)}
                  >
                    + {p.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleQuickAdd}>
                <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr", gap: "0.6rem" }}>
                  <div className="field">
                    <label htmlFor="quick-label">Item / Meal</label>
                    <input
                      id="quick-label"
                      className="input"
                      placeholder="e.g. Masala Dosa at cafe"
                      value={qLabel}
                      onChange={(e) => setQLabel(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="quick-slot">Slot</label>
                    <select
                      id="quick-slot"
                      className="select"
                      value={qSlot}
                      onChange={(e) => setQSlot(e.target.value)}
                    >
                      <option value="breakfast">Breakfast</option>
                      <option value="lunch">Lunch</option>
                      <option value="dinner">Dinner</option>
                      <option value="snack">Snack</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "0.45rem" }}>
                  <div className="field">
                    <label>Kcal</label>
                    <input type="number" className="input mono" value={qKcal} onChange={(e) => setQKcal(Number(e.target.value))} />
                  </div>
                  <div className="field">
                    <label>P (g)</label>
                    <input type="number" className="input mono" value={qProtein} onChange={(e) => setQProtein(Number(e.target.value))} />
                  </div>
                  <div className="field">
                    <label>C (g)</label>
                    <input type="number" className="input mono" value={qCarbs} onChange={(e) => setQCarbs(Number(e.target.value))} />
                  </div>
                  <div className="field">
                    <label>F (g)</label>
                    <input type="number" className="input mono" value={qFat} onChange={(e) => setQFat(Number(e.target.value))} />
                  </div>
                  <div className="field">
                    <label>₹</label>
                    <input type="number" className="input mono" value={qCost} onChange={(e) => setQCost(Number(e.target.value))} />
                  </div>
                </div>

                <button type="submit" id="quick-add-submit" className="btn btn-primary btn-sm">
                  Add to {date}
                </button>
              </form>
            </div>

            <div className="panel">
              <h2 className="panel-title">7-Day Consistency</h2>
              <div className="trend-bars">
                {summary.trend_7d.map((pt) => {
                  const pct = maxTrendKcal > 0 ? Math.min(100, (pt.kcal / maxTrendKcal) * 100) : 0;
                  const dayLabel = pt.date.slice(5);
                  return (
                    <div key={pt.date} className="trend-col">
                      <span className="mono" style={{ fontSize: "0.7rem", color: "var(--ink-muted)" }}>
                        {pt.kcal > 0 ? Math.round(pt.kcal) : "—"}
                      </span>
                      <div className="trend-bar-wrap">
                        <div
                          className="trend-bar-fill"
                          style={{
                            height: `${pct}%`,
                            background: pt.date === date ? "var(--herb)" : "var(--terracotta)",
                          }}
                        />
                      </div>
                      <span className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-secondary)" }}>
                        {dayLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
