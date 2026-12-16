export interface Macros {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
}

export interface Ingredient {
  id: string;
  name: string;
  category: string;
  aliases: string[];
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g: number;
  price_per_kg_inr: number;
  unit_grams: Record<string, number>;
  source: string;
}

export interface RecipeStep {
  order: number;
  instruction: string;
  duration_min?: number;
}

export interface VersionIngredient {
  id?: string;
  ingredient_id?: string | null;
  display_name: string;
  raw_text?: string;
  quantity: number;
  unit: string;
  resolved_grams: number;
  confidence: "exact" | "estimated" | "needs_review";
  sort_order: number;
}

export interface IngredientInput {
  ingredient_id?: string | null;
  display_name: string;
  raw_text?: string;
  quantity: number;
  unit: string;
}

export interface Branch {
  id: string;
  dish_id: string;
  name: string;
  head_version_id?: string | null;
  created_at: string;
}

export interface RecipeVersion {
  id: string;
  dish_id: string;
  branch_id: string;
  parent_version_id?: string | null;
  version_label: string;
  commit_message: string;
  servings: number;
  prep_minutes: number;
  cook_minutes: number;
  steps: RecipeStep[];
  ingredients?: VersionIngredient[];
  total_macros: Macros;
  per_serving_macros: Macros;
  total_cost_inr: number;
  cost_per_serving_inr: number;
  created_at: string;
}

export interface Dish {
  id: string;
  user_id: string;
  title: string;
  description: string;
  status: "to_try" | "testing" | "perfected";
  source_url: string;
  photo_uri?: string;
  tags: string[];
  default_branch_id?: string | null;
  branches?: Branch[];
  created_at: string;
  updated_at: string;
}

export interface DishSummary extends Dish {
  head_version_id?: string | null;
  head_version_label?: string;
  per_serving_macros: Macros;
  cost_per_serving_inr: number;
  avg_rating?: number | null;
  branch_count: number;
}

export interface RecipeSummary {
  servings: number;
  total_macros: Macros;
  per_serving_macros: Macros;
  total_cost_inr: number;
  cost_per_serving_inr: number;
  needs_review_count: number;
}

export interface MetricDelta {
  from: number;
  to: number;
  delta: number;
  percent_change: number;
}

export interface VersionDiff {
  from_version_id: string;
  from_label: string;
  to_version_id: string;
  to_label: string;
  per_serving_impact: {
    kcal: MetricDelta;
    protein_g: MetricDelta;
    carbs_g: MetricDelta;
    fat_g: MetricDelta;
    fiber_g: MetricDelta;
    cost_inr: MetricDelta;
  };
  ingredients: Array<{
    status: "added" | "removed" | "modified" | "unchanged";
    display_name: string;
    from_quantity?: number;
    from_unit?: string;
    from_grams?: number;
    to_quantity?: number;
    to_unit?: string;
    to_grams?: number;
    delta_grams: number;
  }>;
  steps: Array<{
    status: "added" | "removed" | "modified" | "unchanged";
    order: number;
    from_instruction?: string;
    to_instruction?: string;
  }>;
}

export interface CookLog {
  id: string;
  version_id: string;
  rating: number;
  notes: string;
  flavor_profile: Record<string, number>;
  photo_url?: string;
  cooked_at: string;
}

export interface UserTargets {
  user_id: string;
  display_name: string;
  daily_kcal_target: number;
  protein_target_g: number;
  carbs_target_g: number;
  fat_target_g: number;
}

export interface DailyMealLog {
  id: string;
  log_date: string;
  meal_slot: "breakfast" | "lunch" | "dinner" | "snack" | "meal";
  version_id?: string | null;
  label: string;
  servings: number;
  snapshot_macros: Macros;
  snapshot_cost_inr: number;
  logged_at: string;
}

export interface DailyTrendPoint {
  date: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  cost_inr: number;
}

export interface DailySummary {
  date: string;
  targets: UserTargets;
  consumed: Macros;
  remaining: Macros;
  total_cost_inr: number;
  meals: DailyMealLog[];
  trend_7d: DailyTrendPoint[];
}

export interface ImportJob {
  id: string;
  source_url: string;
  status: "queued" | "extracting" | "ready" | "failed";
  dish_id?: string | null;
  error_message?: string;
  created_at: string;
}

export interface ReplacementItem {
  ingredient_id?: string | null;
  display_name: string;
  quantity: number;
  unit: string;
  resolved_grams: number;
}

export interface SwapOption {
  id: string;
  label: string;
  reason: string;
  technique_tip: string;
  replacements: ReplacementItem[];
  delta_kcal_per_serving: number;
  delta_protein_per_serving: number;
  delta_carbs_per_serving: number;
  delta_fat_per_serving: number;
  delta_cost_per_serving_inr: number;
}

export interface IngredientSuggestion {
  source_sort_order: number;
  original_display_name: string;
  original_quantity: number;
  original_unit: string;
  original_grams: number;
  options: SwapOption[];
}

export interface TweakProposal {
  version_id: string;
  version_label: string;
  goal: "balanced" | "higher_protein" | "lower_calorie";
  source: "gemini" | "culinary_engine";
  suggested_branch_name: string;
  suggestions: IngredientSuggestion[];
}

export interface UserAccount {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
}

export interface AIQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
}

export interface AuthResponse {
  token: string;
  user: UserAccount;
}


