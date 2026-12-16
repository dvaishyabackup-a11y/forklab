import type {
  Branch,
  CookLog,
  DailyMealLog,
  DailySummary,
  Dish,
  DishSummary,
  ImportJob,
  Ingredient,
  IngredientInput,
  Macros,
  RecipeStep,
  RecipeSummary,
  RecipeVersion,
  TweakProposal,
  UserTargets,
  VersionDiff,
  VersionIngredient,
} from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL || "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  searchIngredients(query = "", limit = 30) {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    params.set("limit", String(limit));
    return request<{ ingredients: Ingredient[] }>(`/api/v1/ingredients?${params.toString()}`);
  },

  previewRecipe(servings: number, ingredients: IngredientInput[]) {
    return request<{ summary: RecipeSummary; ingredients: VersionIngredient[] }>(
      "/api/v1/recipes/preview",
      {
        method: "POST",
        body: JSON.stringify({ servings, ingredients }),
      }
    );
  },

  listDishes(opts?: { status?: string; fitsRemaining?: boolean }) {
    const params = new URLSearchParams();
    if (opts?.status) params.set("status", opts.status);
    if (opts?.fitsRemaining) params.set("fits_remaining", "true");
    const qs = params.toString();
    return request<{ dishes: DishSummary[]; fits_remaining: boolean; remaining_kcal: number }>(
      `/api/v1/dishes${qs ? `?${qs}` : ""}`
    );
  },

  createDish(payload: {
    title: string;
    description?: string;
    status?: string;
    source_url?: string;
    tags?: string[];
    servings: number;
    commit_message?: string;
    steps: RecipeStep[];
    ingredients: IngredientInput[];
  }) {
    return request<{ dish: Dish; initial_version: RecipeVersion }>("/api/v1/dishes", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getDish(dishId: string) {
    return request<{ dish: Dish; versions: RecipeVersion[] }>(`/api/v1/dishes/${dishId}`);
  },

  createBranch(dishId: string, name: string, fromVersionId?: string) {
    return request<Branch>(`/api/v1/dishes/${dishId}/branches`, {
      method: "POST",
      body: JSON.stringify({ name, from_version_id: fromVersionId }),
    });
  },

  createVersion(
    dishId: string,
    payload: {
      branch_id: string;
      version_label?: string;
      commit_message: string;
      servings: number;
      steps: RecipeStep[];
      ingredients: IngredientInput[];
    }
  ) {
    return request<RecipeVersion>(`/api/v1/dishes/${dishId}/versions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getVersion(versionId: string, servings?: number) {
    const qs = servings ? `?servings=${servings}` : "";
    return request<RecipeVersion>(`/api/v1/versions/${versionId}${qs}`);
  },

  diffVersions(dishId: string, fromId: string, toId: string) {
    return request<VersionDiff>(`/api/v1/dishes/${dishId}/diff?from=${fromId}&to=${toId}`);
  },

  listCookLogs(versionId: string) {
    return request<{ cook_logs: CookLog[] }>(`/api/v1/versions/${versionId}/cook-logs`);
  },

  createCookLog(
    versionId: string,
    payload: { rating: number; notes: string; flavor_profile: Record<string, number> }
  ) {
    return request<CookLog>(`/api/v1/versions/${versionId}/cook-logs`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getDailySummary(date?: string) {
    const qs = date ? `?date=${date}` : "";
    return request<DailySummary>(`/api/v1/daily-logs${qs}`);
  },

  logMeal(payload: {
    log_date?: string;
    meal_slot: string;
    version_id?: string;
    servings: number;
    label?: string;
    macros?: Macros;
    cost_inr?: number;
  }) {
    return request<DailyMealLog>("/api/v1/daily-logs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteMealLog(logId: string) {
    return request<void>(`/api/v1/daily-logs/${logId}`, { method: "DELETE" });
  },

  updateTargets(targets: Omit<UserTargets, "user_id" | "display_name">) {
    return request<UserTargets>("/api/v1/user/targets", {
      method: "PUT",
      body: JSON.stringify(targets),
    });
  },

  importReel(sourceUrl: string, caption: string) {
    return request<ImportJob>("/api/v1/imports/reel", {
      method: "POST",
      body: JSON.stringify({ source_url: sourceUrl, caption }),
    });
  },

  getImportJob(jobId: string) {
    return request<ImportJob>(`/api/v1/imports/${jobId}`);
  },

  suggestTweaks(versionId: string, goal: "balanced" | "higher_protein" | "lower_calorie" = "balanced") {
    return request<TweakProposal>(`/api/v1/versions/${versionId}/suggest-tweaks`, {
      method: "POST",
      body: JSON.stringify({ goal }),
    });
  },
};
