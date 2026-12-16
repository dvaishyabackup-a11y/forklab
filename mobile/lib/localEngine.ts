import AsyncStorage from "@react-native-async-storage/async-storage";
import { SEED_INGREDIENTS } from "./localData";
import type {
  Branch,
  CookLog,
  DailyMealLog,
  DailySummary,
  DailyTrendPoint,
  Dish,
  DishSummary,
  ImportJob,
  Ingredient,
  IngredientInput,
  IngredientSuggestion,
  Macros,
  MetricDelta,
  RecipeStep,
  RecipeSummary,
  RecipeVersion,
  ReplacementItem,
  SwapOption,
  TweakProposal,
  UserTargets,
  VersionDiff,
  VersionIngredient,
} from "./types";

const STATE_KEY = "forklab_local_db_v1";

interface LocalDB {
  ingredients: Ingredient[];
  dishes: Dish[];
  branches: Branch[];
  versions: RecipeVersion[];
  cookLogs: CookLog[];
  mealLogs: DailyMealLog[];
  importJobs: ImportJob[];
  targets: UserTargets;
}

const UNIT_ALIASES: Record<string, string> = {
  g: "g", gm: "g", gms: "g", gram: "g", grams: "g",
  kg: "kg", kgs: "kg", mg: "mg", oz: "oz", lb: "lb",
  ml: "ml", l: "l", litre: "l", liter: "l",
  tbsp: "tbsp", tbsps: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp",
  tsp: "tsp", tsps: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  cup: "cup", cups: "cup",
  katori: "katori", katoris: "katori", bowl: "katori", bowls: "katori",
  pc: "piece", pcs: "piece", piece: "piece", pieces: "piece",
  clove: "clove", cloves: "clove", scoop: "scoop", scoops: "scoop",
  slice: "slice", slices: "slice", cube: "cube", cubes: "cube",
  egg: "egg", eggs: "egg", medium: "medium", small: "small", large: "large",
  pinch: "pinch", glass: "glass",
};

const DIRECT_MASS: Record<string, number> = {
  g: 1, kg: 1000, mg: 0.001, oz: 28.3495, lb: 453.592,
};

const FALLBACK_VOL: Record<string, number> = {
  ml: 1, l: 1000, tsp: 5, tbsp: 15, cup: 240, katori: 150, glass: 250, pinch: 0.5,
};

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function normalizeUnit(unit: string): string {
  const clean = unit.trim().toLowerCase().replace(/\.+$/, "");
  return UNIT_ALIASES[clean] || clean;
}

function resolveGrams(qty: number, unit: string, ing?: Ingredient): { grams: number; confidence: "exact" | "estimated" | "needs_review" } {
  if (qty <= 0) return { grams: 0, confidence: "exact" };
  const norm = normalizeUnit(unit);
  if (DIRECT_MASS[norm]) return { grams: round2(qty * DIRECT_MASS[norm]), confidence: "exact" };
  if (ing?.unit_grams?.[norm]) return { grams: round2(qty * ing.unit_grams[norm]), confidence: "exact" };
  if (FALLBACK_VOL[norm]) return { grams: round2(qty * FALLBACK_VOL[norm]), confidence: "estimated" };
  return { grams: 0, confidence: "needs_review" };
}

function findIngredient(library: Ingredient[], id?: string | null, name?: string): Ingredient | undefined {
  if (id) {
    const byId = library.find((i) => i.id === id);
    if (byId) return byId;
  }
  if (name) {
    const q = name.trim().toLowerCase();
    const exact = library.find(
      (i) => i.name.toLowerCase() === q || i.aliases.some((a) => a.toLowerCase() === q)
    );
    if (exact) return exact;
    return library.find(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        q.includes(i.name.toLowerCase()) ||
        i.aliases.some((a) => q.includes(a.toLowerCase()) || a.toLowerCase().includes(q))
    );
  }
  return undefined;
}

function calcSingle(ing: Ingredient | undefined, grams: number) {
  if (!ing || grams <= 0) return { kcal: 0, p: 0, c: 0, f: 0, fiber: 0, cost: 0 };
  const f100 = grams / 100;
  return {
    kcal: ing.kcal_per_100g * f100,
    p: ing.protein_per_100g * f100,
    c: ing.carbs_per_100g * f100,
    f: ing.fat_per_100g * f100,
    fiber: ing.fiber_per_100g * f100,
    cost: (grams / 1000) * ing.price_per_kg_inr,
  };
}

function resolveAndSummarize(library: Ingredient[], inputs: IngredientInput[], servings: number): {
  resolved: VersionIngredient[];
  summary: RecipeSummary;
} {
  const srv = servings > 0 ? servings : 1;
  let totKcal = 0, totP = 0, totC = 0, totF = 0, totFiber = 0, totCost = 0;
  let needsReview = 0;

  const resolved: VersionIngredient[] = inputs.map((inItem, idx) => {
    const ing = findIngredient(library, inItem.ingredient_id, inItem.display_name);
    const { grams, confidence } = resolveGrams(inItem.quantity, inItem.unit, ing);
    const finalConf = ing ? confidence : "needs_review";
    if (finalConf === "needs_review") {
      needsReview++;
    } else {
      const m = calcSingle(ing, grams);
      totKcal += m.kcal;
      totP += m.p;
      totC += m.c;
      totF += m.f;
      totFiber += m.fiber;
      totCost += m.cost;
    }

    return {
      id: uid("vi"),
      ingredient_id: ing?.id ?? inItem.ingredient_id ?? null,
      display_name: inItem.display_name || ing?.name || "Ingredient",
      raw_text: inItem.raw_text || "",
      quantity: inItem.quantity,
      unit: normalizeUnit(inItem.unit),
      resolved_grams: grams,
      confidence: finalConf,
      sort_order: idx + 1,
    };
  });

  const total_macros: Macros = {
    kcal: round2(totKcal),
    protein_g: round2(totP),
    carbs_g: round2(totC),
    fat_g: round2(totF),
    fiber_g: round2(totFiber),
  };
  const per_serving_macros: Macros = {
    kcal: round2(totKcal / srv),
    protein_g: round2(totP / srv),
    carbs_g: round2(totC / srv),
    fat_g: round2(totF / srv),
    fiber_g: round2(totFiber / srv),
  };

  return {
    resolved,
    summary: {
      servings: srv,
      total_macros,
      per_serving_macros,
      total_cost_inr: round2(totCost),
      cost_per_serving_inr: round2(totCost / srv),
      needs_review_count: needsReview,
    },
  };
}

function makeStarterDB(): LocalDB {
  const now = new Date().toISOString();
  const ing = SEED_INGREDIENTS;

  // Starter Dish 1: Dhaba Paneer Masala (perfect for testing Healthier Swaps & Git Diff!)
  const dish1Id = "dish-dhaba-paneer";
  const branchMainId = "branch-dhaba-main";
  const v1Id = "ver-dhaba-v1";
  const { resolved: v1Ings, summary: v1Sum } = resolveAndSummarize(
    ing,
    [
      { ingredient_id: "ing-paneer-full", display_name: "Paneer (Full Fat)", quantity: 200, unit: "g" },
      { ingredient_id: "ing-heavy-cream", display_name: "Heavy Cream / Fresh Cream", quantity: 100, unit: "g" },
      { ingredient_id: "ing-ghee", display_name: "Desi Ghee", quantity: 2, unit: "tbsp" },
      { ingredient_id: "ing-onion", display_name: "Onion (Raw)", quantity: 1, unit: "medium" },
      { ingredient_id: "ing-tomato", display_name: "Tomato (Raw)", quantity: 2, unit: "medium" },
    ],
    2
  );

  // Starter Dish 2: Street-Style Smoky Chicken Tikka Bowl
  const dish2Id = "dish-tikka-bowl";
  const branch2Id = "branch-tikka-main";
  const v2Id = "ver-tikka-v1";
  const { resolved: v2Ings, summary: v2Sum } = resolveAndSummarize(
    ing,
    [
      { ingredient_id: "ing-chicken-breast", display_name: "Chicken Breast (Raw)", quantity: 300, unit: "g" },
      { ingredient_id: "ing-hung-curd", display_name: "Hung Curd / Greek Yogurt", quantity: 1, unit: "katori" },
      { ingredient_id: "ing-ghee", display_name: "Desi Ghee", quantity: 1, unit: "tbsp" },
      { ingredient_id: "ing-onion", display_name: "Onion (Raw)", quantity: 1, unit: "medium" },
    ],
    2
  );

  return {
    ingredients: [...SEED_INGREDIENTS],
    dishes: [
      {
        id: dish1Id,
        user_id: "local-chef",
        title: "Dhaba Paneer Masala",
        description: "Rich restaurant-style paneer gravy",
        status: "testing",
        source_url: "",
        photo_uri: "builtin:paneer",
        tags: ["indian", "paneer"],
        default_branch_id: branchMainId,
        created_at: now,
        updated_at: now,
      },
      {
        id: dish2Id,
        user_id: "local-chef",
        title: "Smoky Chicken Tikka Bowl",
        description: "Charred tikka with creamy hung curd",
        status: "perfected",
        source_url: "",
        photo_uri: "builtin:tikka",
        tags: ["high-protein", "bowl"],
        default_branch_id: branch2Id,
        created_at: now,
        updated_at: now,
      },
    ],
    branches: [
      { id: branchMainId, dish_id: dish1Id, name: "main", head_version_id: v1Id, created_at: now },
      { id: branch2Id, dish_id: dish2Id, name: "main", head_version_id: v2Id, created_at: now },
    ],
    versions: [
      {
        id: v1Id,
        dish_id: dish1Id,
        branch_id: branchMainId,
        version_label: "v1.0",
        commit_message: "Original rich dhaba recipe",
        servings: 2,
        prep_minutes: 10,
        cook_minutes: 20,
        steps: [
          { order: 1, instruction: "Slow-brown sliced onions and ginger-garlic in desi ghee." },
          { order: 2, instruction: "Cook down blended tomatoes with kashmiri chili, coriander, and garam masala." },
          { order: 3, instruction: "Fold in paneer cubes and heavy cream; simmer 4 minutes and finish with kasuri methi." },
        ],
        ingredients: v1Ings,
        total_macros: v1Sum.total_macros,
        per_serving_macros: v1Sum.per_serving_macros,
        total_cost_inr: v1Sum.total_cost_inr,
        cost_per_serving_inr: v1Sum.cost_per_serving_inr,
        created_at: now,
      },
      {
        id: v2Id,
        dish_id: dish2Id,
        branch_id: branch2Id,
        version_label: "v1.0",
        commit_message: "Baseline smoky tikka bowl",
        servings: 2,
        prep_minutes: 15,
        cook_minutes: 15,
        steps: [
          { order: 1, instruction: "Marinate chicken breast cubes in hung curd, tikka spices, and lime for 20 mins." },
          { order: 2, instruction: "Sear hot in desi ghee until charred; toss with crisp red onions." },
        ],
        ingredients: v2Ings,
        total_macros: v2Sum.total_macros,
        per_serving_macros: v2Sum.per_serving_macros,
        total_cost_inr: v2Sum.total_cost_inr,
        cost_per_serving_inr: v2Sum.cost_per_serving_inr,
        created_at: now,
      },
    ],
    cookLogs: [
      {
        id: "cook-1",
        version_id: v2Id,
        rating: 9.0,
        notes: "Super juicy at 2 mins per side — great for hitting protein goals.",
        flavor_profile: { salt: 8, spice: 8, acid: 7 },
        cooked_at: now,
      },
    ],
    mealLogs: [],
    importJobs: [],
    targets: {
      user_id: "local-chef",
      display_name: "Home Chef",
      daily_kcal_target: 2100,
      protein_target_g: 145,
      carbs_target_g: 220,
      fat_target_g: 65,
    },
  };
}

let dbCache: LocalDB | null = null;

async function loadDB(): Promise<LocalDB> {
  if (dbCache) return dbCache;
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalDB;
      let changed = false;
      for (const d of parsed.dishes || []) {
        if (d.id === "dish-dhaba-paneer" && !d.photo_uri) {
          d.photo_uri = "builtin:paneer";
          changed = true;
        } else if (d.id === "dish-tikka-bowl" && !d.photo_uri) {
          d.photo_uri = "builtin:tikka";
          changed = true;
        }
      }
      dbCache = parsed;
      if (changed) await saveDB(parsed);
      return dbCache;
    }
  } catch {}
  dbCache = makeStarterDB();
  await saveDB(dbCache);
  return dbCache;
}

async function saveDB(db: LocalDB): Promise<void> {
  dbCache = db;
  await AsyncStorage.setItem(STATE_KEY, JSON.stringify(db));
}

function makeDelta(fromVal: number, toVal: number): MetricDelta {
  const delta = round2(toVal - fromVal);
  const pct = fromVal > 0 ? round2((delta / fromVal) * 100) : 0;
  return { from: round2(fromVal), to: round2(toVal), delta, percent_change: pct };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function extractMetaContent(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, "i"),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeHtmlEntities(m[1]).trim();
  }
  return "";
}

function cleanInstagramMetaCaption(raw: string): string {
  // Typical og:description: '12K likes, 45 comments - chef on Jan 1, 2026: "Ingredients: ..."'
  const colonQuote = raw.match(/:\s*["“]([\s\S]+?)["”]?\s*$/);
  if (colonQuote?.[1]) return colonQuote[1].trim();
  return raw.trim();
}

async function fetchPublicReelCaption(sourceUrl: string): Promise<{ caption: string; imageUrl: string }> {
  const candidates: string[] = [];
  const igMatch = sourceUrl.match(/instagram\.com\/(?:reel|reels|p)\/([A-Za-z0-9_-]+)/i);
  if (igMatch?.[1]) {
    candidates.push(`https://www.instagram.com/reel/${igMatch[1]}/embed/captioned/`);
    candidates.push(`https://www.instagram.com/p/${igMatch[1]}/embed/captioned/`);
  }
  candidates.push(sourceUrl);

  let bestImage = "";
  for (const url of candidates) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      clearTimeout(timeout);
      if (!res.ok) continue;
      const html = await res.text();

      const ogImg = extractMetaContent(html, "og:image");
      if (ogImg && !bestImage) bestImage = ogImg;

      // 1) Try Instagram embed captioned block
      const capDiv = html.match(/class=["'][^"']*Caption[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
      if (capDiv?.[1]) {
        const plain = decodeHtmlEntities(
          capDiv[1]
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/p>/gi, "\n")
            .replace(/<[^>]+>/g, " ")
        )
          .replace(/[ \t]+/g, " ")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
        if (plain.length >= 25) {
          return { caption: plain, imageUrl: bestImage };
        }
      }

      // 2) Fallback to og:description / meta description
      const ogDesc =
        extractMetaContent(html, "og:description") || extractMetaContent(html, "description");
      const cleaned = cleanInstagramMetaCaption(ogDesc);
      if (
        cleaned.length >= 25 &&
        !cleaned.toLowerCase().includes("create an account or log in to instagram")
      ) {
        return { caption: cleaned, imageUrl: bestImage };
      }
    } catch {
      // Try next candidate
    }
  }
  return { caption: "", imageUrl: bestImage };
}

function parseHeuristicCaption(sourceUrl: string, text: string) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  let title = "Imported Reel Recipe";
  let servings = 2;
  const srvMatch = text.match(/(?:serves|servings|portions?)\s*[:\-]?\s*(\d+(?:\.\d+)?)/i);
  if (srvMatch) servings = Number(srvMatch[1]) || 2;

  const ingRegex = /^(?:[-•*▪︎]+\s*|\d+[\.\)]\s+)?(\d+(?:\.\d+)?|\d+\/\d+)\s*(kg|gms?|grams?|g|ml|l|litres?|liters?|tbsps?|tablespoons?|tsps?|teaspoons?|cups?|katoris?|bowls?|pcs?|pieces?|cloves?|scoops?|slices?|cubes?|eggs?|medium|small|large|pinch(?:es)?)\b\.?\s*(?:of\s+)?(.+)$/i;
  const stepRegex = /^(?:step\s*)?(\d+)[\.\)\-:]\s*(.+)$/i;

  const ingredients: IngredientInput[] = [];
  const steps: RecipeStep[] = [];
  let inSteps = false;
  let titleSet = false;

  for (const line of lines) {
    if (line.startsWith("#")) continue;
    const lower = line.toLowerCase();
    if (lower.includes("method") || lower.includes("instructions") || lower.includes("steps") || lower.includes("directions")) {
      inSteps = true;
      continue;
    }
    if (lower.includes("ingredients")) {
      inSteps = false;
      continue;
    }

    if (!inSteps) {
      const m = line.match(ingRegex);
      if (m) {
        const rawNum = m[1];
        const qty = rawNum.includes("/")
          ? Number(rawNum.split("/")[0]) / (Number(rawNum.split("/")[1]) || 1)
          : Number(rawNum);
        ingredients.push({
          display_name: m[3].replace(/^[-–:\s]+/, "").trim(),
          quantity: qty || 1,
          unit: normalizeUnit(m[2]),
          raw_text: line,
        });
        continue;
      }
    }

    const sm = line.match(stepRegex);
    if (sm) {
      inSteps = true;
      steps.push({ order: steps.length + 1, instruction: sm[2].trim() });
      continue;
    }

    if (!titleSet && line.length <= 90) {
      title = line.replace(/^[*_#\s]+|[*_#\s]+$/g, "");
      titleSet = true;
      continue;
    }

    if (inSteps) {
      const clean = line.replace(/^[-•*\s]+/, "").trim();
      if (clean) steps.push({ order: steps.length + 1, instruction: clean });
    }
  }

  if (steps.length === 0) {
    steps.push({ order: 1, instruction: "Review imported ingredients and refine steps after your first cook." });
  }
  return { title, servings, ingredients, steps, description: sourceUrl ? `Imported from ${sourceUrl}` : "" };
}

function buildSwapOption(
  id: string,
  label: string,
  reason: string,
  tip: string,
  origIng: Ingredient | undefined,
  origGrams: number,
  specs: Array<{ ing: Ingredient; qty: number; unit: string }>,
  servings: number
): SwapOption {
  const orig = calcSingle(origIng, origGrams);
  let newKcal = 0, newP = 0, newC = 0, newF = 0, newCost = 0;
  const replacements: ReplacementItem[] = specs.map((sp) => {
    const { grams } = resolveGrams(sp.qty, sp.unit, sp.ing);
    const m = calcSingle(sp.ing, grams);
    newKcal += m.kcal;
    newP += m.p;
    newC += m.c;
    newF += m.f;
    newCost += m.cost;
    return {
      ingredient_id: sp.ing.id,
      display_name: sp.ing.name,
      quantity: sp.qty,
      unit: normalizeUnit(sp.unit),
      resolved_grams: round2(grams),
    };
  });

  return {
    id,
    label,
    reason,
    technique_tip: tip,
    replacements,
    delta_kcal_per_serving: round2((newKcal - orig.kcal) / servings),
    delta_protein_per_serving: round2((newP - orig.p) / servings),
    delta_carbs_per_serving: round2((newC - orig.c) / servings),
    delta_fat_per_serving: round2((newF - orig.f) / servings),
    delta_cost_per_serving_inr: round2((newCost - orig.cost) / servings),
  };
}

async function suggestWithGeminiDirect(
  ver: RecipeVersion,
  library: Ingredient[],
  goal: "balanced" | "higher_protein" | "lower_calorie",
  apiKey: string
): Promise<IngredientSuggestion[] | null> {
  const ingLines = (ver.ingredients || [])
    .map((vi) => `${vi.sort_order}. ${vi.display_name} — ${vi.quantity} ${vi.unit} (${vi.resolved_grams}g)`)
    .join("\n");
  const libNames = library.map((l) => l.name).join(", ");
  const prompt = `You are an expert Indian & global culinary chef and nutritionist.
Given this recipe (goal: ${goal}), suggest 1 to 2 taste-preserving healthier swap alternatives for each rich or improvable ingredient (e.g., cream -> hung curd OR low-fat paneer + milk blend; full-fat paneer -> low-fat paneer; butter/ghee -> half fat + technique).
Use ONLY ingredient names from this canonical library list for replacements: ${libNames}

Recipe ingredients:
${ingLines}

Return ONLY valid JSON:
{
  "suggestions": [
    {
      "source_sort_order": 2,
      "options": [
        {
          "label": "Hung Curd / Greek Yogurt",
          "reason": "Keeps velvety richness with 3x protein and less saturated fat",
          "technique_tip": "Whisk in off-heat so it doesn't curdle",
          "replacements": [{"ingredient_name": "Hung Curd / Greek Yogurt", "quantity": 100, "unit": "g"}]
        }
      ]
    }
  ]
}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.25 },
        }),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;
    const parsed = JSON.parse(rawText) as {
      suggestions?: Array<{
        source_sort_order: number;
        options: Array<{
          label: string;
          reason: string;
          technique_tip: string;
          replacements: Array<{ ingredient_name: string; quantity: number; unit: string }>;
        }>;
      }>;
    };
    const servings = ver.servings > 0 ? ver.servings : 1;
    const out: IngredientSuggestion[] = [];
    for (const s of parsed.suggestions || []) {
      const vi = (ver.ingredients || []).find((x) => x.sort_order === s.source_sort_order);
      if (!vi) continue;
      const origIng = findIngredient(library, vi.ingredient_id, vi.display_name);
      const opts: SwapOption[] = [];
      for (let i = 0; i < (s.options || []).length; i++) {
        const o = s.options[i];
        const specs: Array<{ ing: Ingredient; qty: number; unit: string }> = [];
        for (const rep of o.replacements || []) {
          const matched = findIngredient(library, null, rep.ingredient_name);
          if (matched && rep.quantity > 0) specs.push({ ing: matched, qty: rep.quantity, unit: rep.unit });
        }
        if (specs.length > 0) {
          opts.push(
            buildSwapOption(`ai-${vi.sort_order}-${i + 1}`, o.label, o.reason, o.technique_tip, origIng, vi.resolved_grams, specs, servings)
          );
        }
      }
      if (opts.length > 0) {
        out.push({
          source_sort_order: vi.sort_order,
          original_display_name: vi.display_name,
          original_quantity: vi.quantity,
          original_unit: vi.unit,
          original_grams: vi.resolved_grams,
          options: opts,
        });
      }
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

function suggestCulinaryRulesLocal(
  ver: RecipeVersion,
  library: Ingredient[],
  goal: "balanced" | "higher_protein" | "lower_calorie"
): IngredientSuggestion[] {
  const servings = ver.servings > 0 ? ver.servings : 1;
  const out: IngredientSuggestion[] = [];

  for (const vi of ver.ingredients || []) {
    const origIng = findIngredient(library, vi.ingredient_id, vi.display_name);
    const grams = vi.resolved_grams;
    if (grams <= 0) continue;

    const lower = `${vi.display_name} ${origIng?.name || ""}`.toLowerCase();
    const options: SwapOption[] = [];

    if (["heavy cream", "fresh cream", "amul cream", "malai"].some((k) => lower.includes(k))) {
      const hung = findIngredient(library, "ing-hung-curd", "hung curd");
      if (hung) {
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-hungcurd`,
            "Hung Curd / Greek Yogurt",
            "Replaces saturated cream fat with thick protein-rich curd while keeping velvety body.",
            "Turn flame off and whisk hung curd in slowly (tempered with 1 tbsp warm gravy) so it stays silky without curdling.",
            origIng, grams, [{ ing: hung, qty: round1(grams), unit: "g" }], servings
          )
        );
      }
      const lowP = findIngredient(library, "ing-paneer-low", "low-fat paneer");
      const milk = findIngredient(library, "ing-milk", "whole milk");
      if (lowP && milk) {
        const pQty = round1(grams * 0.65);
        const mQty = round1(grams * 0.45);
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-paneermilk`,
            "Low-Fat Paneer + Milk Blend",
            "Neutral, zero-tang restaurant-style creamy base packed with extra protein.",
            `Blend ${pQty}g low-fat paneer with ${mQty}ml warm milk until completely smooth, then stir in during the final 2 minutes.`,
            origIng, grams, [{ ing: lowP, qty: pQty, unit: "g" }, { ing: milk, qty: mQty, unit: "ml" }], servings
          )
        );
      }
    } else if (lower.includes("paneer") && !lower.includes("low-fat") && !lower.includes("low fat")) {
      const boost = goal === "higher_protein" ? 1.2 : 1.0;
      const lowP = findIngredient(library, "ing-paneer-low", "low-fat paneer");
      if (lowP) {
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-lowfatpaneer`,
            "Low-Fat Paneer",
            "Cuts fat by ~60% while boosting protein per bite with the same familiar paneer texture.",
            "Soak cubes in warm lightly salted water for 5 minutes before folding into the gravy so they stay soft and juicy.",
            origIng, grams, [{ ing: lowP, qty: round1(grams * boost), unit: "g" }], servings
          )
        );
      }
      const tofu = findIngredient(library, "ing-tofu", "firm tofu");
      if (tofu) {
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-tofu`,
            "Firm Tofu (Pan-Seared)",
            "Lighter calories and dairy-free protein that soaks up masala deeply.",
            "Press dry and pan-sear with a pinch of turmeric & chaat masala before adding so it mimics grilled paneer.",
            origIng, grams, [{ ing: tofu, qty: round1(grams * boost), unit: "g" }], servings
          )
        );
      }
    } else if ((lower.includes("butter") || lower.includes("ghee")) && grams >= 10) {
      const halfQty = Math.max(0.5, round2(vi.quantity * 0.5));
      if (origIng) {
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-halvefat`,
            `Halve to ${halfQty} ${vi.unit}`,
            "Cuts pure fat calories in half while keeping the exact same butter/ghee aroma.",
            "Splash 2 tbsp water while browning onions and reserve half the ghee/butter to swirl in at the finish for maximum aroma.",
            origIng, grams, [{ ing: origIng, qty: halfQty, unit: vi.unit }], servings
          )
        );
      }
      const oil = findIngredient(library, "ing-olive-oil", "olive oil");
      if (oil) {
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-oliveoil`,
            "Lighter Olive Oil Swap",
            "Shifts saturated fat to heart-healthy monounsaturated fats at fewer total calories.",
            "Use olive oil for the base saute and finish with roasted kasuri methi to keep a rich dhaba finish.",
            origIng, grams, [{ ing: oil, qty: round1(grams * 0.55), unit: "g" }], servings
          )
        );
      }
    } else if (lower.includes("chicken thigh")) {
      const breast = findIngredient(library, "ing-chicken-breast", "chicken breast");
      if (breast) {
        const boost = goal === "higher_protein" ? 1.15 : 1.0;
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-breast`,
            "Chicken Breast (Velveted)",
            "Cuts fat by ~64% and increases lean protein per serving.",
            "Marinate pieces with 1 tbsp dahi + pinch of salt for 15 mins and cook just until tender so it stays as juicy as thigh.",
            origIng, grams, [{ ing: breast, qty: round1(grams * boost), unit: "g" }], servings
          )
        );
      }
    } else if (lower.includes("egg") && !lower.includes("white") && grams >= 100) {
      const whites = findIngredient(library, "ing-egg-white", "egg white");
      if (origIng && whites) {
        const wholeCount = Math.max(1, Math.floor((grams / 50) / 2));
        const whiteCount = Math.max(2, Math.round(grams / 50 - wholeCount) + 1);
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-eggmix`,
            `${wholeCount} Whole + ${whiteCount} Egg Whites`,
            "Keeps yolk richness while slashing fat and raising total protein.",
            "Whisk whole eggs and whites together vigorously with a splash of milk for a fluffy scramble/omelette.",
            origIng, grams, [{ ing: origIng, qty: wholeCount, unit: "piece" }, { ing: whites, qty: whiteCount, unit: "piece" }], servings
          )
        );
      }
    } else if ((lower.includes("dahi") || lower.includes("curd")) && !lower.includes("hung") && !lower.includes("greek")) {
      const hung = findIngredient(library, "ing-hung-curd", "hung curd");
      if (hung) {
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-greekcurd`,
            "Hung Curd / Greek Yogurt",
            "Nearly 3x the protein with a thicker, creamier mouthfeel.",
            "Loosen hung curd with 1–2 tbsp water if needed to match original gravy consistency.",
            origIng, grams, [{ ing: hung, qty: round1(grams), unit: "g" }], servings
          )
        );
      }
    } else if (lower.includes("cheese")) {
      const hung = findIngredient(library, "ing-hung-curd", "hung curd");
      if (origIng) {
        const specs = [{ ing: origIng, qty: round1(grams * 0.5), unit: "g" }];
        if (hung) specs.push({ ing: hung, qty: round1(grams * 0.6), unit: "g" });
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-lightcheese`,
            "50% Cheese + Hung Curd Blend",
            "Preserves the melted cheese hit while cutting heavy fat and adding protein.",
            "Fold hung curd into the warm sauce off-heat for body, then melt remaining cheese right on top.",
            origIng, grams, specs, servings
          )
        );
      }
    } else if ((lower.includes("basmati rice") || lower.includes("pasta")) && grams >= 80) {
      const soya = findIngredient(library, "ing-soya-chunks", "soya chunks");
      if (origIng && soya) {
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-soyaboost`,
            "70% Grain + 30% Soya Chunks Boost",
            "Adds substantial plant protein and fiber while keeping the dish hearty.",
            "Boil soya chunks in salted water, squeeze dry, and pan-toast with spices before folding in.",
            origIng, grams, [{ ing: origIng, qty: round1(grams * 0.72), unit: "g" }, { ing: soya, qty: round1(grams * 0.28), unit: "g" }], servings
          )
        );
      }
    } else if ((lower.includes("honey") || lower.includes("jaggery")) && grams >= 12) {
      if (origIng) {
        const cutQty = round2(vi.quantity * 0.6);
        options.push(
          buildSwapOption(
            `opt-${vi.sort_order}-cutsweet`,
            `Trim Sweetener to ${cutQty} ${vi.unit}`,
            "Reduces added sugars by 40% without losing perceived sweetness.",
            "Add a pinch of green cardamom or cinnamon — warm aromatics amplify sweetness on the palate with zero extra calories.",
            origIng, grams, [{ ing: origIng, qty: cutQty, unit: vi.unit }], servings
          )
        );
      }
    }

    if (options.length > 0) {
      out.push({
        source_sort_order: vi.sort_order,
        original_display_name: vi.display_name,
        original_quantity: vi.quantity,
        original_unit: vi.unit,
        original_grams: round2(grams),
        options,
      });
    }
  }
  return out;
}

export const localEngine = {
  async health() {
    await loadDB();
    return { status: { postgres: "on-device", redis: "on-device" } };
  },

  async searchIngredients(query = "", limit = 30) {
    const db = await loadDB();
    const q = query.trim().toLowerCase();
    const list = !q
      ? db.ingredients
      : db.ingredients.filter(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            i.aliases.some((a) => a.toLowerCase().includes(q)) ||
            i.category.toLowerCase().includes(q)
        );
    return { ingredients: list.slice(0, limit) };
  },

  async previewRecipe(servings: number, ingredients: IngredientInput[]) {
    const db = await loadDB();
    const { resolved, summary } = resolveAndSummarize(db.ingredients, ingredients, servings);
    return { summary, ingredients: resolved };
  },

  async listDishes(opts?: { status?: string; fitsRemaining?: boolean }) {
    const db = await loadDB();
    const daily = await this.getDailySummary();
    const remainingKcal = daily.remaining.kcal;

    const summaries: DishSummary[] = db.dishes
      .filter((d) => !opts?.status || d.status === opts.status)
      .map((d) => {
        const dishBranches = db.branches.filter((b) => b.dish_id === d.id);
        const defBranch = dishBranches.find((b) => b.id === d.default_branch_id) || dishBranches[0];
        const headVer = db.versions.find((v) => v.id === defBranch?.head_version_id);
        const dishVerIds = new Set(db.versions.filter((v) => v.dish_id === d.id).map((v) => v.id));
        const ratings = db.cookLogs.filter((c) => dishVerIds.has(c.version_id)).map((c) => c.rating);
        const avg = ratings.length > 0 ? round2(ratings.reduce((a, b) => a + b, 0) / ratings.length) : null;

        return {
          ...d,
          head_version_id: headVer?.id ?? null,
          head_version_label: headVer?.version_label ?? "v1.0",
          per_serving_macros: headVer?.per_serving_macros ?? { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 },
          cost_per_serving_inr: headVer?.cost_per_serving_inr ?? 0,
          avg_rating: avg,
          branch_count: dishBranches.length,
        };
      })
      .filter((ds) => !opts?.fitsRemaining || remainingKcal <= 0 || ds.per_serving_macros.kcal <= remainingKcal);

    return { dishes: summaries, fits_remaining: !!opts?.fitsRemaining, remaining_kcal: remainingKcal };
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
    const db = await loadDB();
    const now = new Date().toISOString();
    const dishId = uid("dish");
    const branchId = uid("branch");
    const verId = uid("ver");
    const { resolved, summary } = resolveAndSummarize(db.ingredients, payload.ingredients, payload.servings || 1);

    const branch: Branch = { id: branchId, dish_id: dishId, name: "main", head_version_id: verId, created_at: now };
    const dish: Dish = {
      id: dishId,
      user_id: "local-chef",
      title: payload.title,
      description: payload.description || "",
      status: (payload.status as Dish["status"]) || "testing",
      source_url: payload.source_url || "",
      photo_uri: payload.photo_uri || "",
      tags: payload.tags || [],
      default_branch_id: branchId,
      branches: [branch],
      created_at: now,
      updated_at: now,
    };
    const ver: RecipeVersion = {
      id: verId,
      dish_id: dishId,
      branch_id: branchId,
      version_label: "v1.0",
      commit_message: payload.commit_message || "Initial recipe",
      servings: payload.servings || 1,
      prep_minutes: 0,
      cook_minutes: 0,
      steps: payload.steps || [],
      ingredients: resolved,
      total_macros: summary.total_macros,
      per_serving_macros: summary.per_serving_macros,
      total_cost_inr: summary.total_cost_inr,
      cost_per_serving_inr: summary.cost_per_serving_inr,
      created_at: now,
    };

    db.dishes.unshift(dish);
    db.branches.push(branch);
    db.versions.unshift(ver);
    await saveDB(db);
    return { dish, initial_version: ver };
  },

  async updateDishPhoto(dishId: string, photoUri: string) {
    const db = await loadDB();
    const dish = db.dishes.find((d) => d.id === dishId);
    if (!dish) throw new Error("Dish not found");
    dish.photo_uri = photoUri;
    dish.updated_at = new Date().toISOString();
    await saveDB(db);
    return dish;
  },

  async getDish(dishId: string) {
    const db = await loadDB();
    const dish = db.dishes.find((d) => d.id === dishId);
    if (!dish) throw new Error("Dish not found");
    const branches = db.branches.filter((b) => b.dish_id === dishId);
    const versions = db.versions.filter((v) => v.dish_id === dishId);
    return { dish: { ...dish, branches }, versions };
  },

  async createBranch(dishId: string, name: string, fromVersionId?: string) {
    const db = await loadDB();
    const clean = name.trim().toLowerCase();
    const exists = db.branches.find((b) => b.dish_id === dishId && b.name === clean);
    if (exists) throw new Error(`Branch "${clean}" already exists`);
    const branch: Branch = {
      id: uid("branch"),
      dish_id: dishId,
      name: clean,
      head_version_id: fromVersionId || null,
      created_at: new Date().toISOString(),
    };
    db.branches.push(branch);
    await saveDB(db);
    return branch;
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
    const db = await loadDB();
    const branch = db.branches.find((b) => b.id === payload.branch_id && b.dish_id === dishId);
    if (!branch) throw new Error("Branch not found");

    const count = db.versions.filter((v) => v.branch_id === branch.id).length;
    const { resolved, summary } = resolveAndSummarize(db.ingredients, payload.ingredients, payload.servings || 1);
    const now = new Date().toISOString();
    const ver: RecipeVersion = {
      id: uid("ver"),
      dish_id: dishId,
      branch_id: branch.id,
      parent_version_id: branch.head_version_id,
      version_label: payload.version_label?.trim() || `v1.${count}`,
      commit_message: payload.commit_message || "Recipe tweak",
      servings: payload.servings || 1,
      prep_minutes: 0,
      cook_minutes: 0,
      steps: payload.steps || [],
      ingredients: resolved,
      total_macros: summary.total_macros,
      per_serving_macros: summary.per_serving_macros,
      total_cost_inr: summary.total_cost_inr,
      cost_per_serving_inr: summary.cost_per_serving_inr,
      created_at: now,
    };

    branch.head_version_id = ver.id;
    const dish = db.dishes.find((d) => d.id === dishId);
    if (dish) dish.updated_at = now;
    db.versions.unshift(ver);
    await saveDB(db);
    return ver;
  },

  async getVersion(versionId: string, servings?: number) {
    const db = await loadDB();
    const found = db.versions.find((v) => v.id === versionId);
    if (!found) throw new Error("Version not found");
    const ver: RecipeVersion = JSON.parse(JSON.stringify(found));
    if (servings && servings > 0 && ver.servings > 0 && servings !== ver.servings) {
      const ratio = servings / ver.servings;
      ver.ingredients = (ver.ingredients || []).map((vi) => ({
        ...vi,
        quantity: round2(vi.quantity * ratio),
        resolved_grams: round2(vi.resolved_grams * ratio),
      }));
      ver.servings = servings;
      ver.total_macros = {
        kcal: round2(ver.per_serving_macros.kcal * servings),
        protein_g: round2(ver.per_serving_macros.protein_g * servings),
        carbs_g: round2(ver.per_serving_macros.carbs_g * servings),
        fat_g: round2(ver.per_serving_macros.fat_g * servings),
        fiber_g: round2(ver.per_serving_macros.fiber_g * servings),
      };
      ver.total_cost_inr = round2(ver.total_cost_inr * ratio);
    }
    return ver;
  },

  async diffVersions(_dishId: string, fromId: string, toId: string): Promise<VersionDiff> {
    const fromVer = await this.getVersion(fromId);
    const toVer = await this.getVersion(toId);

    const keyOf = (vi: VersionIngredient) =>
      vi.ingredient_id ? `id:${vi.ingredient_id}` : `name:${vi.display_name.trim().toLowerCase()}`;

    const fromMap = new Map((fromVer.ingredients || []).map((i) => [keyOf(i), i]));
    const seen = new Set<string>();
    const ingDiffs: VersionDiff["ingredients"] = [];

    for (const toItem of toVer.ingredients || []) {
      const k = keyOf(toItem);
      seen.add(k);
      const fromItem = fromMap.get(k);
      if (!fromItem) {
        ingDiffs.push({
          status: "added",
          display_name: toItem.display_name,
          to_quantity: toItem.quantity,
          to_unit: toItem.unit,
          to_grams: toItem.resolved_grams,
          delta_grams: round2(toItem.resolved_grams),
        });
      } else {
        const deltaGrams = round2(toItem.resolved_grams - fromItem.resolved_grams);
        const changed = Math.abs(deltaGrams) > 0.01 || Math.abs(toItem.quantity - fromItem.quantity) > 0.001;
        ingDiffs.push({
          status: changed ? "modified" : "unchanged",
          display_name: toItem.display_name,
          from_quantity: fromItem.quantity,
          from_unit: fromItem.unit,
          from_grams: fromItem.resolved_grams,
          to_quantity: toItem.quantity,
          to_unit: toItem.unit,
          to_grams: toItem.resolved_grams,
          delta_grams: deltaGrams,
        });
      }
    }

    for (const fromItem of fromVer.ingredients || []) {
      if (!seen.has(keyOf(fromItem))) {
        ingDiffs.push({
          status: "removed",
          display_name: fromItem.display_name,
          from_quantity: fromItem.quantity,
          from_unit: fromItem.unit,
          from_grams: fromItem.resolved_grams,
          delta_grams: round2(-fromItem.resolved_grams),
        });
      }
    }

    const maxSteps = Math.max(fromVer.steps?.length || 0, toVer.steps?.length || 0);
    const stepDiffs: VersionDiff["steps"] = [];
    for (let i = 0; i < maxSteps; i++) {
      const f = fromVer.steps?.[i]?.instruction?.trim();
      const t = toVer.steps?.[i]?.instruction?.trim();
      if (f && t) {
        stepDiffs.push({ status: f === t ? "unchanged" : "modified", order: i + 1, from_instruction: f, to_instruction: t });
      } else if (t) {
        stepDiffs.push({ status: "added", order: i + 1, to_instruction: t });
      } else if (f) {
        stepDiffs.push({ status: "removed", order: i + 1, from_instruction: f });
      }
    }

    return {
      from_version_id: fromVer.id,
      from_label: fromVer.version_label,
      to_version_id: toVer.id,
      to_label: toVer.version_label,
      per_serving_impact: {
        kcal: makeDelta(fromVer.per_serving_macros.kcal, toVer.per_serving_macros.kcal),
        protein_g: makeDelta(fromVer.per_serving_macros.protein_g, toVer.per_serving_macros.protein_g),
        carbs_g: makeDelta(fromVer.per_serving_macros.carbs_g, toVer.per_serving_macros.carbs_g),
        fat_g: makeDelta(fromVer.per_serving_macros.fat_g, toVer.per_serving_macros.fat_g),
        fiber_g: makeDelta(fromVer.per_serving_macros.fiber_g, toVer.per_serving_macros.fiber_g),
        cost_inr: makeDelta(fromVer.cost_per_serving_inr, toVer.cost_per_serving_inr),
      },
      ingredients: ingDiffs,
      steps: stepDiffs,
    };
  },

  async listCookLogs(versionId: string) {
    const db = await loadDB();
    return { cook_logs: db.cookLogs.filter((c) => c.version_id === versionId) };
  },

  async createCookLog(versionId: string, payload: { rating: number; notes: string; flavor_profile: Record<string, number> }) {
    const db = await loadDB();
    const cl: CookLog = {
      id: uid("cook"),
      version_id: versionId,
      rating: payload.rating,
      notes: payload.notes,
      flavor_profile: payload.flavor_profile || {},
      cooked_at: new Date().toISOString(),
    };
    db.cookLogs.unshift(cl);
    await saveDB(db);
    return cl;
  },

  async getDailySummary(date?: string): Promise<DailySummary> {
    const db = await loadDB();
    const targetDate = date || todayISO();
    const meals = db.mealLogs.filter((m) => m.log_date === targetDate);
    const consumed: Macros = meals.reduce(
      (acc, m) => ({
        kcal: round2(acc.kcal + m.snapshot_macros.kcal),
        protein_g: round2(acc.protein_g + m.snapshot_macros.protein_g),
        carbs_g: round2(acc.carbs_g + m.snapshot_macros.carbs_g),
        fat_g: round2(acc.fat_g + m.snapshot_macros.fat_g),
        fiber_g: round2(acc.fiber_g + m.snapshot_macros.fiber_g),
      }),
      { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 }
    );
    const totalCost = round2(meals.reduce((acc, m) => acc + m.snapshot_cost_inr, 0));

    const trend7d: DailyTrendPoint[] = [];
    const baseTime = new Date(`${targetDate}T12:00:00Z`).getTime();
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(baseTime - offset * 86400000).toISOString().slice(0, 10);
      const dayMeals = db.mealLogs.filter((m) => m.log_date === d);
      trend7d.push({
        date: d,
        kcal: round2(dayMeals.reduce((s, m) => s + m.snapshot_macros.kcal, 0)),
        protein_g: round2(dayMeals.reduce((s, m) => s + m.snapshot_macros.protein_g, 0)),
        carbs_g: round2(dayMeals.reduce((s, m) => s + m.snapshot_macros.carbs_g, 0)),
        fat_g: round2(dayMeals.reduce((s, m) => s + m.snapshot_macros.fat_g, 0)),
        cost_inr: round2(dayMeals.reduce((s, m) => s + m.snapshot_cost_inr, 0)),
      });
    }

    return {
      date: targetDate,
      targets: db.targets,
      consumed,
      remaining: {
        kcal: round2(Math.max(0, db.targets.daily_kcal_target - consumed.kcal)),
        protein_g: round2(Math.max(0, db.targets.protein_target_g - consumed.protein_g)),
        carbs_g: round2(Math.max(0, db.targets.carbs_target_g - consumed.carbs_g)),
        fat_g: round2(Math.max(0, db.targets.fat_target_g - consumed.fat_g)),
        fiber_g: 0,
      },
      total_cost_inr: totalCost,
      meals,
      trend_7d: trend7d,
    };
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
    const db = await loadDB();
    let label = payload.label || "Meal";
    let macros: Macros = payload.macros || { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 };
    let cost = payload.cost_inr || 0;
    const srv = payload.servings > 0 ? payload.servings : 1;

    if (payload.version_id) {
      const ver = db.versions.find((v) => v.id === payload.version_id);
      if (!ver) throw new Error("Recipe version not found");
      const dish = db.dishes.find((d) => d.id === ver.dish_id);
      label = payload.label || `${dish?.title || "Dish"} (${ver.version_label})`;
      macros = {
        kcal: round2(ver.per_serving_macros.kcal * srv),
        protein_g: round2(ver.per_serving_macros.protein_g * srv),
        carbs_g: round2(ver.per_serving_macros.carbs_g * srv),
        fat_g: round2(ver.per_serving_macros.fat_g * srv),
        fiber_g: round2(ver.per_serving_macros.fiber_g * srv),
      };
      cost = round2(ver.cost_per_serving_inr * srv);
    }

    const entry: DailyMealLog = {
      id: uid("meal"),
      log_date: payload.log_date || todayISO(),
      meal_slot: (payload.meal_slot as DailyMealLog["meal_slot"]) || "meal",
      version_id: payload.version_id || null,
      label,
      servings: srv,
      snapshot_macros: macros,
      snapshot_cost_inr: cost,
      logged_at: new Date().toISOString(),
    };
    db.mealLogs.push(entry);
    await saveDB(db);
    return entry;
  },

  async deleteMealLog(logId: string) {
    const db = await loadDB();
    db.mealLogs = db.mealLogs.filter((m) => m.id !== logId);
    await saveDB(db);
  },

  async updateTargets(targets: Omit<UserTargets, "user_id" | "display_name">) {
    const db = await loadDB();
    db.targets = { ...db.targets, ...targets };
    await saveDB(db);
    return db.targets;
  },

  async importReel(sourceUrl: string, caption: string, geminiApiKey = "") {
    const db = await loadDB();
    const now = new Date().toISOString();
    const jobId = uid("job");

    let effectiveCaption = caption.trim();
    let fetchedPhotoUri = "";

    // When shared directly from Instagram ("Share -> ForkLab"), only the URL arrives.
    // Attempt to fetch the public Reel embed/metadata caption + thumbnail automatically.
    if (!effectiveCaption && sourceUrl.trim()) {
      const fetched = await fetchPublicReelCaption(sourceUrl.trim());
      if (fetched.caption) effectiveCaption = fetched.caption;
      if (fetched.imageUrl) fetchedPhotoUri = fetched.imageUrl;
    }

    if (!effectiveCaption) {
      const failed: ImportJob = {
        id: jobId,
        source_url: sourceUrl,
        status: "failed",
        error_message:
          "Instagram hid this Reel's caption. Paste the caption text below, or share a screenshot of the ingredients to ForkLab.",
        created_at: now,
      };
      db.importJobs.unshift(failed);
      await saveDB(db);
      return failed;
    }

    let parsed = parseHeuristicCaption(sourceUrl, effectiveCaption);
    if (geminiApiKey.trim()) {
      try {
        const prompt = `Extract a structured cooking recipe from this Instagram Reel caption.
Return ONLY valid JSON:
{"title":"Dish Name","servings":2,"ingredients":[{"display_name":"Low-Fat Paneer","quantity":200,"unit":"g"}],"steps":[{"order":1,"instruction":"Step text"}]}
Caption:
${effectiveCaption}`;
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiApiKey.trim())}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
            }),
          }
        );
        if (res.ok) {
          const data = await res.json();
          const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (raw) {
            const aiParsed = JSON.parse(raw);
            if (aiParsed?.title && Array.isArray(aiParsed?.ingredients) && aiParsed.ingredients.length > 0) {
              parsed = {
                title: aiParsed.title,
                servings: Number(aiParsed.servings) || 2,
                ingredients: aiParsed.ingredients,
                steps: Array.isArray(aiParsed.steps) && aiParsed.steps.length > 0 ? aiParsed.steps : parsed.steps,
                description: sourceUrl ? `Imported from ${sourceUrl}` : "",
              };
            }
          }
        }
      } catch {}
    }

    const created = await this.createDish({
      title: parsed.title,
      description: parsed.description,
      status: "to_try",
      source_url: sourceUrl,
      photo_uri: fetchedPhotoUri,
      tags: ["reel-import"],
      servings: parsed.servings,
      commit_message: "Imported from Reel",
      steps: parsed.steps,
      ingredients: parsed.ingredients,
    });

    const job: ImportJob = {
      id: jobId,
      source_url: sourceUrl,
      status: "ready",
      dish_id: created.dish.id,
      created_at: now,
    };
    db.importJobs.unshift(job);
    await saveDB(db);
    return job;
  },

  async getImportJob(jobId: string) {
    const db = await loadDB();
    const job = db.importJobs.find((j) => j.id === jobId);
    if (!job) throw new Error("Import job not found");
    return job;
  },

  async importFromImage(base64Data: string, mimeType: string, geminiApiKey: string, titleHint = "") {
    if (!geminiApiKey.trim()) {
      throw new Error(
        "Add your free Gemini API key in Settings -> AI Chef Swaps first to scan recipe photos & screenshots."
      );
    }
    const db = await loadDB();
    const libNames = db.ingredients.map((i) => i.name).join(", ");
    const prompt = `You are a culinary recipe OCR & nutrition extractor.
Look carefully at this image (it may be an Instagram Reel screenshot, cookbook page, handwritten recipe, or ingredient list).
Extract the dish title, estimated servings, EVERY ingredient with quantity and standard unit (g, ml, tbsp, tsp, cup, katori, piece, scoop, or "to taste"), and any visible steps.
Prefer matching ingredient names to this canonical library where appropriate: ${libNames}
${titleHint ? `User hint for dish name: ${titleHint}` : ""}

Return ONLY valid JSON:
{
  "title": "Dish Name",
  "description": "Short 1-line summary",
  "servings": 2,
  "ingredients": [{"display_name": "Paneer (Full Fat)", "quantity": 200, "unit": "g", "raw_text": "200g paneer"}],
  "steps": [{"order": 1, "instruction": "Cooking step"}]
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiApiKey.trim())}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: mimeType || "image/jpeg",
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini Vision error (${res.status}): ${errText.slice(0, 140) || "check your API key"}`);
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error("Could not read a recipe from this image — try a clearer photo or screenshot.");
    }

    const parsed = JSON.parse(rawText) as {
      title?: string;
      description?: string;
      servings?: number;
      ingredients?: IngredientInput[];
      steps?: RecipeStep[];
    };

    const ingredients = Array.isArray(parsed.ingredients) ? parsed.ingredients : [];
    if (ingredients.length === 0) {
      throw new Error("No ingredients were detected in that image. Try cropping closer to the ingredient list.");
    }

    const steps: RecipeStep[] =
      Array.isArray(parsed.steps) && parsed.steps.length > 0
        ? parsed.steps
        : [{ order: 1, instruction: "Scanned from photo — add your cooking steps after your first cook." }];

    return this.createDish({
      title: parsed.title?.trim() || titleHint.trim() || "Scanned Recipe",
      description: parsed.description?.trim() || "Extracted from recipe photo / screenshot via Gemini Vision",
      status: "to_try",
      tags: ["photo-scan"],
      servings: Number(parsed.servings) > 0 ? Number(parsed.servings) : 2,
      commit_message: "Scanned from photo / screenshot",
      steps,
      ingredients,
    });
  },

  async importFromAudio(base64Data: string, mimeType: string, geminiApiKey: string, titleHint = "") {
    if (!geminiApiKey.trim()) {
      throw new Error(
        "Add your free Gemini API key in Settings -> AI Chef Swaps first to dictate recipes by voice."
      );
    }
    const db = await loadDB();
    const libNames = db.ingredients.map((i) => i.name).join(", ");
    const prompt = `You are an expert Indian & global culinary chef listening to a home cook dictate a recipe aloud (may be in English, Hindi, or Hinglish like "ek katori dahi, 250 gram paneer, do tamatar").
Listen carefully to the audio clip and extract:
1. Dish title
2. Servings (default 2 if not stated)
3. Every ingredient with exact quantity and standard unit (g, ml, tbsp, tsp, cup, katori, piece, scoop, or "to taste")
4. Ordered cooking steps (if spoken; otherwise synthesize 2-3 clean steps)
5. A brief transcript summary

Prefer matching ingredient names to this canonical library where appropriate: ${libNames}
${titleHint ? `User hint for dish name: ${titleHint}` : ""}

Return ONLY valid JSON:
{
  "title": "Dish Name",
  "description": "Short 1-line summary",
  "servings": 2,
  "ingredients": [{"display_name": "Low-Fat Paneer", "quantity": 250, "unit": "g", "raw_text": "250g paneer"}],
  "steps": [{"order": 1, "instruction": "Saute onions in ghee until golden"}]
}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiApiKey.trim())}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: mimeType || "audio/mp4",
                    data: base64Data,
                  },
                },
              ],
            },
          ],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini Audio error (${res.status}): ${errText.slice(0, 140) || "check your API key"}`);
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error("Could not hear a recipe in that recording — try speaking a bit closer to the mic.");
    }

    const parsed = JSON.parse(rawText) as {
      title?: string;
      description?: string;
      servings?: number;
      ingredients?: IngredientInput[];
      steps?: RecipeStep[];
    };

    const ingredients = Array.isArray(parsed.ingredients) ? parsed.ingredients : [];
    if (ingredients.length === 0) {
      throw new Error("No ingredients were detected in your recording. Try naming quantities like '200g paneer, 1 tbsp ghee'.");
    }

    const steps: RecipeStep[] =
      Array.isArray(parsed.steps) && parsed.steps.length > 0
        ? parsed.steps
        : [{ order: 1, instruction: "Dictated by voice — refine your method steps after cooking." }];

    return this.createDish({
      title: parsed.title?.trim() || titleHint.trim() || "Voice Recipe",
      description: parsed.description?.trim() || "Dictated by voice via Gemini Audio",
      status: "to_try",
      tags: ["voice-note"],
      servings: Number(parsed.servings) > 0 ? Number(parsed.servings) : 2,
      commit_message: "Dictated via voice recording",
      steps,
      ingredients,
    });
  },

  async suggestTweaks(
    versionId: string,
    goal: "balanced" | "higher_protein" | "lower_calorie" = "balanced",
    geminiApiKey = ""
  ): Promise<TweakProposal> {
    const db = await loadDB();
    const ver = await this.getVersion(versionId);
    const branchName = goal === "higher_protein" ? "high-protein" : goal === "lower_calorie" ? "lighter-cut" : "healthier";

    if (geminiApiKey.trim()) {
      const aiSuggestions = await suggestWithGeminiDirect(ver, db.ingredients, goal, geminiApiKey.trim());
      if (aiSuggestions && aiSuggestions.length > 0) {
        return {
          version_id: ver.id,
          version_label: ver.version_label,
          goal,
          source: "gemini",
          suggested_branch_name: branchName,
          suggestions: aiSuggestions,
        };
      }
    }

    return {
      version_id: ver.id,
      version_label: ver.version_label,
      goal,
      source: "culinary_engine",
      suggested_branch_name: branchName,
      suggestions: suggestCulinaryRulesLocal(ver, db.ingredients, goal),
    };
  },
};
