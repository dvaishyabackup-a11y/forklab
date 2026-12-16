import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { localEngine } from "./localEngine";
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

const STORAGE_URL_KEY = "forklab_api_base_url";
const STORAGE_MODE_KEY = "forklab_storage_mode";
const STORAGE_GEMINI_KEY = "forklab_gemini_api_key";

export type StorageMode = "local" | "remote";

export function getDefaultApiUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, "");
  }
  if (Platform.OS === "android") {
    return "http://10.0.2.2:8080";
  }
  return "http://localhost:8080";
}

let cachedMode: StorageMode | null = null;
let cachedBaseUrl: string | null = null;
let cachedGeminiKey: string | null = null;

export async function getStorageMode(): Promise<StorageMode> {
  if (cachedMode) return cachedMode;
  try {
    const saved = await AsyncStorage.getItem(STORAGE_MODE_KEY);
    if (saved === "local" || saved === "remote") {
      cachedMode = saved;
      return cachedMode;
    }
  } catch {}
  // Default to 100% On-Device (zero hosting needed!) unless EXPO_PUBLIC_API_URL was explicitly baked in.
  cachedMode = process.env.EXPO_PUBLIC_API_URL ? "remote" : "local";
  return cachedMode;
}

export async function setStorageMode(mode: StorageMode): Promise<StorageMode> {
  cachedMode = mode;
  await AsyncStorage.setItem(STORAGE_MODE_KEY, mode);
  return mode;
}

export async function getGeminiApiKey(): Promise<string> {
  if (cachedGeminiKey !== null) return cachedGeminiKey;
  try {
    cachedGeminiKey = (await AsyncStorage.getItem(STORAGE_GEMINI_KEY)) || "";
    return cachedGeminiKey;
  } catch {
    cachedGeminiKey = "";
    return "";
  }
}

export async function setGeminiApiKey(key: string): Promise<string> {
  const clean = key.trim();
  cachedGeminiKey = clean;
  await AsyncStorage.setItem(STORAGE_GEMINI_KEY, clean);
  return clean;
}

export async function getApiBaseUrl(): Promise<string> {
  if (cachedBaseUrl) return cachedBaseUrl;
  try {
    const saved = await AsyncStorage.getItem(STORAGE_URL_KEY);
    if (saved && saved.trim()) {
      cachedBaseUrl = saved.trim().replace(/\/$/, "");
      return cachedBaseUrl;
    }
  } catch {}
  cachedBaseUrl = getDefaultApiUrl();
  return cachedBaseUrl;
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const clean = url.trim().replace(/\/$/, "") || getDefaultApiUrl();
  cachedBaseUrl = clean;
  await AsyncStorage.setItem(STORAGE_URL_KEY, clean);
  return clean;
}

async function remoteRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const base = await getApiBaseUrl();
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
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

async function isLocal(): Promise<boolean> {
  return (await getStorageMode()) === "local";
}

export const api = {
  async health() {
    if (await isLocal()) return localEngine.health();
    return remoteRequest<{ status: { postgres: string; redis: string } }>("/healthz");
  },

  async searchIngredients(query = "", limit = 30) {
    if (await isLocal()) return localEngine.searchIngredients(query, limit);
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    params.set("limit", String(limit));
    return remoteRequest<{ ingredients: Ingredient[] }>(`/api/v1/ingredients?${params.toString()}`);
  },

  async previewRecipe(servings: number, ingredients: IngredientInput[]) {
    if (await isLocal()) return localEngine.previewRecipe(servings, ingredients);
    return remoteRequest<{ summary: RecipeSummary; ingredients: VersionIngredient[] }>(
      "/api/v1/recipes/preview",
      {
        method: "POST",
        body: JSON.stringify({ servings, ingredients }),
      }
    );
  },

  async listDishes(opts?: { status?: string; fitsRemaining?: boolean }) {
    if (await isLocal()) return localEngine.listDishes(opts);
    const params = new URLSearchParams();
    if (opts?.status) params.set("status", opts.status);
    if (opts?.fitsRemaining) params.set("fits_remaining", "true");
    const qs = params.toString();
    return remoteRequest<{ dishes: DishSummary[]; fits_remaining: boolean; remaining_kcal: number }>(
      `/api/v1/dishes${qs ? `?${qs}` : ""}`
    );
  },

  async createDish(payload: {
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
    if (await isLocal()) return localEngine.createDish(payload);
    return remoteRequest<{ dish: Dish; initial_version: RecipeVersion }>("/api/v1/dishes", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getDish(dishId: string) {
    if (await isLocal()) return localEngine.getDish(dishId);
    return remoteRequest<{ dish: Dish; versions: RecipeVersion[] }>(`/api/v1/dishes/${dishId}`);
  },

  async createBranch(dishId: string, name: string, fromVersionId?: string) {
    if (await isLocal()) return localEngine.createBranch(dishId, name, fromVersionId);
    return remoteRequest<Branch>(`/api/v1/dishes/${dishId}/branches`, {
      method: "POST",
      body: JSON.stringify({ name, from_version_id: fromVersionId }),
    });
  },

  async createVersion(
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
    if (await isLocal()) return localEngine.createVersion(dishId, payload);
    return remoteRequest<RecipeVersion>(`/api/v1/dishes/${dishId}/versions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getVersion(versionId: string, servings?: number) {
    if (await isLocal()) return localEngine.getVersion(versionId, servings);
    const qs = servings ? `?servings=${servings}` : "";
    return remoteRequest<RecipeVersion>(`/api/v1/versions/${versionId}${qs}`);
  },

  async diffVersions(dishId: string, fromId: string, toId: string) {
    if (await isLocal()) return localEngine.diffVersions(dishId, fromId, toId);
    return remoteRequest<VersionDiff>(`/api/v1/dishes/${dishId}/diff?from=${fromId}&to=${toId}`);
  },

  async listCookLogs(versionId: string) {
    if (await isLocal()) return localEngine.listCookLogs(versionId);
    return remoteRequest<{ cook_logs: CookLog[] }>(`/api/v1/versions/${versionId}/cook-logs`);
  },

  async createCookLog(
    versionId: string,
    payload: { rating: number; notes: string; flavor_profile: Record<string, number> }
  ) {
    if (await isLocal()) return localEngine.createCookLog(versionId, payload);
    return remoteRequest<CookLog>(`/api/v1/versions/${versionId}/cook-logs`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getDailySummary(date?: string) {
    if (await isLocal()) return localEngine.getDailySummary(date);
    const qs = date ? `?date=${date}` : "";
    return remoteRequest<DailySummary>(`/api/v1/daily-logs${qs}`);
  },

  async logMeal(payload: {
    log_date?: string;
    meal_slot: string;
    version_id?: string;
    servings: number;
    label?: string;
    macros?: Macros;
    cost_inr?: number;
  }) {
    if (await isLocal()) return localEngine.logMeal(payload);
    return remoteRequest<DailyMealLog>("/api/v1/daily-logs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async deleteMealLog(logId: string) {
    if (await isLocal()) return localEngine.deleteMealLog(logId);
    return remoteRequest<void>(`/api/v1/daily-logs/${logId}`, { method: "DELETE" });
  },

  async updateTargets(targets: Omit<UserTargets, "user_id" | "display_name">) {
    if (await isLocal()) return localEngine.updateTargets(targets);
    return remoteRequest<UserTargets>("/api/v1/user/targets", {
      method: "PUT",
      body: JSON.stringify(targets),
    });
  },

  async importReel(sourceUrl: string, caption: string) {
    if (await isLocal()) {
      const geminiKey = await getGeminiApiKey();
      return localEngine.importReel(sourceUrl, caption, geminiKey);
    }
    return remoteRequest<ImportJob>("/api/v1/imports/reel", {
      method: "POST",
      body: JSON.stringify({ source_url: sourceUrl, caption }),
    });
  },

  async getImportJob(jobId: string) {
    if (await isLocal()) return localEngine.getImportJob(jobId);
    return remoteRequest<ImportJob>(`/api/v1/imports/${jobId}`);
  },

  async importFromImage(base64Data: string, mimeType: string, titleHint = "") {
    const geminiKey = await getGeminiApiKey();
    return localEngine.importFromImage(base64Data, mimeType, geminiKey, titleHint);
  },

  async importFromAudio(base64Data: string, mimeType: string, titleHint = "") {
    const geminiKey = await getGeminiApiKey();
    return localEngine.importFromAudio(base64Data, mimeType, geminiKey, titleHint);
  },

  async suggestTweaks(
    versionId: string,
    goal: "balanced" | "higher_protein" | "lower_calorie" = "balanced"
  ) {
    if (await isLocal()) {
      const geminiKey = await getGeminiApiKey();
      return localEngine.suggestTweaks(versionId, goal, geminiKey);
    }
    return remoteRequest<TweakProposal>(`/api/v1/versions/${versionId}/suggest-tweaks`, {
      method: "POST",
      body: JSON.stringify({ goal }),
    });
  },
};
