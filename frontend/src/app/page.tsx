"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import type { DailySummary, DishSummary } from "@/lib/types";
import { ImportOrCreateModal } from "@/components/ImportOrCreateModal";

const STATUS_FILTERS = [
  { value: "", label: "All Dishes" },
  { value: "to_try", label: "To Try" },
  { value: "testing", label: "In R&D" },
  { value: "perfected", label: "Perfected" },
];

export default function KitchenLibraryPage() {
  const router = useRouter();
  const [dishes, setDishes] = useState<DishSummary[]>([]);
  const [daily, setDaily] = useState<DailySummary | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [fitsRemaining, setFitsRemaining] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [dishRes, dailyRes] = await Promise.all([
        api.listDishes({ status: statusFilter || undefined, fitsRemaining }),
        api.getDailySummary(),
      ]);
      setDishes(dishRes.dishes || []);
      setDaily(dailyRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load kitchen library");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, fitsRemaining]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <section>
      <div className="page-header">
        <div>
          <h1 className="page-title">Kitchen R&amp;D Library</h1>
          <p className="page-subtitle">
            Import Reels as <span className="mono">v1.0</span>, fork healthier or cafe-ready
            branches, and track exact macros &amp; ₹ cost per plate.
          </p>
        </div>

        <button
          type="button"
          id="open-import-modal-btn"
          className="btn btn-primary"
          onClick={() => setModalOpen(true)}
        >
          + Import Reel / New Dish
        </button>
      </div>

      <div className="toolbar">
        <div className="chip-group" role="tablist" aria-label="Dish status filter">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value || "all"}
              type="button"
              id={`filter-status-${f.value || "all"}`}
              className={`chip ${statusFilter === f.value ? "active" : ""}`}
              onClick={() => setStatusFilter(f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          id="toggle-fits-remaining"
          className={`chip ${fitsRemaining ? "herb-active" : ""}`}
          onClick={() => setFitsRemaining((v) => !v)}
        >
          {fitsRemaining ? "✓ " : ""}Fits Remaining Macros
          {daily && (
            <span className="mono" style={{ marginLeft: "0.4rem", opacity: 0.85 }}>
              ({Math.round(daily.remaining.kcal)} kcal left)
            </span>
          )}
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="empty-state">Loading your recipes...</div>
      ) : dishes.length === 0 ? (
        <div className="empty-state">
          <p className="serif" style={{ fontSize: "1.25rem", marginBottom: "0.4rem" }}>
            {fitsRemaining
              ? "No saved recipes fit your remaining calories today."
              : "Your kitchen notebook is empty."}
          </p>
          <p style={{ fontSize: "0.9rem", marginBottom: "1rem" }}>
            Paste an Instagram Reel or create your first dish to start versioning.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setModalOpen(true)}
          >
            + Import Reel / New Dish
          </button>
        </div>
      ) : (
        <div className="dish-grid">
          {dishes.map((dish) => (
            <Link
              key={dish.id}
              href={`/dishes/${dish.id}`}
              className="dish-card"
              id={`dish-card-${dish.id}`}
            >
              <div className="dish-card-top">
                <span className={`badge badge-${dish.status}`}>
                  {dish.status.replace("_", " ")}
                </span>
                <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                  {dish.avg_rating != null && (
                    <span className="mono" style={{ fontSize: "0.8rem", color: "var(--saffron)" }}>
                      ★ {dish.avg_rating.toFixed(1)}
                    </span>
                  )}
                  <span className="badge badge-version">
                    {dish.head_version_label || "v1.0"}
                  </span>
                </div>
              </div>

              <div>
                <h2 className="dish-card-title">{dish.title}</h2>
                {dish.description && <p className="dish-card-desc">{dish.description}</p>}
              </div>

              <div className="dish-card-metrics">
                <div className="metric-cell">
                  <span className="metric-label">Per Serving</span>
                  <span className="metric-value">
                    {Math.round(dish.per_serving_macros.kcal)} kcal
                  </span>
                </div>
                <div className="metric-cell">
                  <span className="metric-label">Protein</span>
                  <span className="metric-value protein">
                    {dish.per_serving_macros.protein_g.toFixed(1)}g
                  </span>
                </div>
                <div className="metric-cell">
                  <span className="metric-label">Cost / Plate</span>
                  <span className="metric-value cost">
                    ₹{dish.cost_per_serving_inr.toFixed(0)}
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "0.78rem",
                  color: "var(--ink-muted)",
                }}
              >
                <span className="mono">
                  {dish.branch_count} {dish.branch_count === 1 ? "branch" : "branches"}
                </span>
                <span>Open R&amp;D Lab →</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <ImportOrCreateModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onCreated={(dishId) => {
          setModalOpen(false);
          router.push(`/dishes/${dishId}`);
        }}
      />
    </section>
  );
}
