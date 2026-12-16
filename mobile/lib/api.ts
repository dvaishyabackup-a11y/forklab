import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { localEngine } from "./localEngine";
import type {
  AIQuotaStatus,
  AuthResponse,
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
  UserAccount,
  UserTargets,
  VersionDiff,
  VersionIngredient,
} from "./types";

const STORAGE_URL_KEY = "forklab_api_base_url";
const STORAGE_MODE_KEY = "forklab_storage_mode";
const STORAGE_GEMINI_KEY = "forklab_gemini_api_key";
const STORAGE_AUTH_TOKEN_KEY = "forklab_auth_token";
const STORAGE_AUTH_USER_KEY = "forklab_auth_user";
const STORAGE_CACHE_DISHES_KEY = "forklab_cache_dishes_v1";
const STORAGE_CACHE_DAILY_KEY = "forklab_cache_daily_v1";

export type StorageMode = "local" | "remote";

export interface DishDetailResponse {
  dish: Dish;
  versions: RecipeVersion[];
  active_version?: RecipeVersion;
  cook_logs?: CookLog[];
}

export function getDefaultApiUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, "");
  }
  return "https://forklab-plum.vercel.app";
}

let cachedMode: StorageMode | null = null;
let cachedBaseUrl: string | null = null;
let cachedGeminiKey: string | null = null;
let cachedAuthToken: string | null = null;
let cachedAuthUser: UserAccount | null = null;
let cachedMeQuota: AIQuotaStatus | null = null;
let cachedDishesList: DishSummary[] | null = null;
let cachedDailySummary: DailySummary | null = null;
let cachedIngredientsCatalog: Ingredient[] | null = null;
const cachedDishDetails = new Map<string, DishDetailResponse>();

function clearSessionCaches() {
  cachedAuthUser = null;
  cachedMeQuota = null;
  cachedDishesList = null;
  cachedDailySummary = null;
  cachedDishDetails.clear();
}

export function getCachedDishesSync(): DishSummary[] | null {
  return cachedDishesList;
}

export async function hydrateCachedDishes(): Promise<DishSummary[] | null> {
  if (cachedDishesList) return cachedDishesList;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_CACHE_DISHES_KEY);
    if (!raw) return null;
    cachedDishesList = JSON.parse(raw) as DishSummary[];
    return cachedDishesList;
  } catch {
    return null;
  }
}

export function getCachedDailySummarySync(): DailySummary | null {
  return cachedDailySummary;
}

export async function hydrateCachedDailySummary(): Promise<DailySummary | null> {
  if (cachedDailySummary) return cachedDailySummary;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_CACHE_DAILY_KEY);
    if (!raw) return null;
    cachedDailySummary = JSON.parse(raw) as DailySummary;
    return cachedDailySummary;
  } catch {
    return null;
  }
}

export function getCachedQuotaSync(): AIQuotaStatus | null {
  return cachedMeQuota;
}

export function getCachedDishDetailSync(dishId: string): DishDetailResponse | null {
  return cachedDishDetails.get(dishId) || null;
}

export async function getStorageMode(): Promise<StorageMode> {
  if (cachedMode) return cachedMode;
  cachedMode = "remote";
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

export async function getAuthToken(): Promise<string> {
  if (cachedAuthToken !== null) return cachedAuthToken;
  try {
    cachedAuthToken = (await AsyncStorage.getItem(STORAGE_AUTH_TOKEN_KEY)) || "";
    return cachedAuthToken;
  } catch {
    cachedAuthToken = "";
    return "";
  }
}

export async function setAuthToken(token: string): Promise<void> {
  cachedAuthToken = token.trim();
  if (cachedAuthToken) {
    await AsyncStorage.setItem(STORAGE_AUTH_TOKEN_KEY, cachedAuthToken);
  } else {
    clearSessionCaches();
    await AsyncStorage.multiRemove([
      STORAGE_AUTH_TOKEN_KEY,
      STORAGE_AUTH_USER_KEY,
      STORAGE_CACHE_DISHES_KEY,
      STORAGE_CACHE_DAILY_KEY,
    ]);
  }
}

export async function getCachedUser(): Promise<UserAccount | null> {
  if (cachedAuthUser) return cachedAuthUser;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_AUTH_USER_KEY);
    if (!raw) return null;
    cachedAuthUser = JSON.parse(raw) as UserAccount;
    return cachedAuthUser;
  } catch {
    return null;
  }
}

export function getCachedUserSync(): UserAccount | null {
  return cachedAuthUser;
}

async function setCachedUser(user: UserAccount | null): Promise<void> {
  cachedAuthUser = user;
  if (user) {
    await AsyncStorage.setItem(STORAGE_AUTH_USER_KEY, JSON.stringify(user));
  } else {
    await AsyncStorage.removeItem(STORAGE_AUTH_USER_KEY);
  }
}

export async function getApiBaseUrl(): Promise<string> {
  if (cachedBaseUrl) return cachedBaseUrl;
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
  const token = await getAuthToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init?.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      headers,
    });
  } catch {
    throw new Error("Could not connect — check your internet and try again.");
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) {
      await setAuthToken("");
    }
    const rawMsg = typeof data?.error === "string" ? data.error.trim() : "";
    if (!rawMsg || rawMsg.includes("{") || rawMsg.toLowerCase().includes("gemini status")) {
      if (res.status === 503 || res.status === 502 || res.status === 504) {
        throw new Error("Our AI chef is busy right now — please try again in a few seconds.");
      }
      throw new Error("Something went wrong — please try again.");
    }
    throw new Error(rawMsg);
  }
  return data as T;
}

async function isLocal(): Promise<boolean> {
  return (await getStorageMode()) === "local";
}

const STORAGE_DISH_PHOTOS_KEY = "forklab_dish_photos_v1";

async function loadPhotoMap(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_DISH_PHOTOS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function saveDishPhotoLocal(dishId: string, photoUri: string): Promise<void> {
  const map = await loadPhotoMap();
  map[dishId] = photoUri;
  await AsyncStorage.setItem(STORAGE_DISH_PHOTOS_KEY, JSON.stringify(map));
}

export const api = {
  async health() {
    if (await isLocal()) return localEngine.health();
    return remoteRequest<{ status: { postgres: string; redis: string } }>("/healthz");
  },

  async register(email: string, password: string, displayName: string) {
    const res = await remoteRequest<AuthResponse>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, display_name: displayName }),
    });
    await setAuthToken(res.token);
    await setCachedUser(res.user);
    return res;
  },

  async login(email: string, password: string) {
    const res = await remoteRequest<AuthResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    await setAuthToken(res.token);
    await setCachedUser(res.user);
    return res;
  },

  async logout() {
    await setAuthToken("");
  },

  async getMe() {
    const res = await remoteRequest<{ user: UserAccount; ai_quota: AIQuotaStatus }>("/api/v1/auth/me");
    if (res?.user) {
      await setCachedUser(res.user);
    }
    if (res?.ai_quota) {
      cachedMeQuota = res.ai_quota;
    }
    return res;
  },

  async getAllIngredients() {
    if (cachedIngredientsCatalog && cachedIngredientsCatalog.length > 0) {
      return cachedIngredientsCatalog;
    }
    const res = await this.searchIngredients("", 100);
    cachedIngredientsCatalog = res.ingredients || [];
    return cachedIngredientsCatalog;
  },

  async estimateFood(query: string) {
    return remoteRequest<{
      label: string;
      serving_note: string;
      macros: Macros;
    }>("/api/v1/foods/estimate", {
      method: "POST",
      body: JSON.stringify({ query }),
    });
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
    const [res, photoMap] = await Promise.all([
      remoteRequest<{ dishes: DishSummary[]; fits_remaining: boolean; remaining_kcal: number }>(
        `/api/v1/dishes${qs ? `?${qs}` : ""}`
      ),
      loadPhotoMap(),
    ]);
    const hydrated = (res.dishes || []).map((d) => ({
      ...d,
      photo_uri: d.photo_uri || photoMap[d.id] || "",
    }));
    if (!opts?.status && !opts?.fitsRemaining) {
      cachedDishesList = hydrated;
      AsyncStorage.setItem(STORAGE_CACHE_DISHES_KEY, JSON.stringify(hydrated)).catch(() => {});
    }
    return {
      ...res,
      dishes: hydrated,
    };
  },

  async createDish(payload: {
    title: string;
    description?: string;
    status?: string;
    source_url?: string;
    photo_uri?: string;
    tags?: string[];
    servings: number;
    commit_message?: string;
    steps: RecipeStep[];
    ingredients: IngredientInput[];
  }) {
    if (await isLocal()) return localEngine.createDish(payload);
    const res = await remoteRequest<{ dish: Dish; initial_version: RecipeVersion }>("/api/v1/dishes", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (payload.photo_uri && res.dish?.id) {
      await saveDishPhotoLocal(res.dish.id, payload.photo_uri);
      res.dish.photo_uri = payload.photo_uri;
    }
    if (res.dish?.id) {
      cachedDishDetails.set(res.dish.id, {
        dish: res.dish,
        versions: res.initial_version ? [res.initial_version] : [],
        active_version: res.initial_version,
        cook_logs: [],
      });
    }
    return res;
  },

  async updateDishPhoto(dishId: string, photoUri: string) {
    await saveDishPhotoLocal(dishId, photoUri);
    const existing = cachedDishDetails.get(dishId);
    if (existing) {
      cachedDishDetails.set(dishId, {
        ...existing,
        dish: { ...existing.dish, photo_uri: photoUri },
      });
    }
    if (cachedDishesList) {
      cachedDishesList = cachedDishesList.map((d) =>
        d.id === dishId ? { ...d, photo_uri: photoUri } : d
      );
    }
    if (await isLocal()) {
      return localEngine.updateDishPhoto(dishId, photoUri);
    }
    return { photo_uri: photoUri };
  },

  async getDish(dishId: string): Promise<DishDetailResponse> {
    if (await isLocal()) return localEngine.getDish(dishId);
    const [res, photoMap] = await Promise.all([
      remoteRequest<DishDetailResponse>(`/api/v1/dishes/${dishId}`),
      loadPhotoMap(),
    ]);
    if (res.dish && !res.dish.photo_uri && photoMap[dishId]) {
      res.dish.photo_uri = photoMap[dishId];
    }
    cachedDishDetails.set(dishId, res);
    return res;
  },

  async deleteDish(dishId: string) {
    if (await isLocal()) return;
    await remoteRequest<void>(`/api/v1/dishes/${dishId}`, { method: "DELETE" });
    cachedDishDetails.delete(dishId);
    if (cachedDishesList) {
      cachedDishesList = cachedDishesList.filter((d) => d.id !== dishId);
      AsyncStorage.setItem(STORAGE_CACHE_DISHES_KEY, JSON.stringify(cachedDishesList)).catch(() => {});
    }
  },

  async createBranch(dishId: string, name: string, fromVersionId?: string) {
    if (await isLocal()) return localEngine.createBranch(dishId, name, fromVersionId);
    const b = await remoteRequest<Branch>(`/api/v1/dishes/${dishId}/branches`, {
      method: "POST",
      body: JSON.stringify({ name, from_version_id: fromVersionId }),
    });
    cachedDishDetails.delete(dishId);
    return b;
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
    const ver = await remoteRequest<RecipeVersion>(`/api/v1/dishes/${dishId}/versions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    cachedDishDetails.delete(dishId);
    return ver;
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
    const res = await remoteRequest<DailySummary>(`/api/v1/daily-logs${qs}`);
    if (!date) {
      cachedDailySummary = res;
      AsyncStorage.setItem(STORAGE_CACHE_DAILY_KEY, JSON.stringify(res)).catch(() => {});
    }
    return res;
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
    const updated = await remoteRequest<UserTargets>("/api/v1/user/targets", {
      method: "PUT",
      body: JSON.stringify(targets),
    });
    if (cachedDailySummary) {
      cachedDailySummary = { ...cachedDailySummary, targets: updated };
    }
    return updated;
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
    if (await isLocal()) {
      const geminiKey = await getGeminiApiKey();
      return localEngine.importFromImage(base64Data, mimeType, geminiKey, titleHint);
    }
    const res = await remoteRequest<{ dish: Dish; initial_version: RecipeVersion; ai_quota?: AIQuotaStatus }>(
      "/api/v1/imports/image",
      {
        method: "POST",
        body: JSON.stringify({ base64_data: base64Data, mime_type: mimeType, title_hint: titleHint }),
      }
    );
    if (res.ai_quota) cachedMeQuota = res.ai_quota;
    if (res.dish?.id) {
      cachedDishDetails.set(res.dish.id, {
        dish: res.dish,
        versions: res.initial_version ? [res.initial_version] : [],
        active_version: res.initial_version,
        cook_logs: [],
      });
    }
    return res;
  },

  async importFromAudio(base64Data: string, mimeType: string, titleHint = "") {
    if (await isLocal()) {
      const geminiKey = await getGeminiApiKey();
      return localEngine.importFromAudio(base64Data, mimeType, geminiKey, titleHint);
    }
    const res = await remoteRequest<{ dish: Dish; initial_version: RecipeVersion; ai_quota?: AIQuotaStatus }>(
      "/api/v1/imports/audio",
      {
        method: "POST",
        body: JSON.stringify({ base64_data: base64Data, mime_type: mimeType, title_hint: titleHint }),
      }
    );
    if (res.ai_quota) cachedMeQuota = res.ai_quota;
    if (res.dish?.id) {
      cachedDishDetails.set(res.dish.id, {
        dish: res.dish,
        versions: res.initial_version ? [res.initial_version] : [],
        active_version: res.initial_version,
        cook_logs: [],
      });
    }
    return res;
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
