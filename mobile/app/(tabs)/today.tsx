import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
  api,
  getAuthToken,
  getCachedDailySummarySync,
  getCachedDishesSync,
  hydrateCachedDailySummary,
  hydrateCachedDishes,
} from "@/lib/api";
import type { DailySummary, DishSummary, Ingredient, Macros } from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

const QUICK_PRESETS = [
  { label: "2 Boiled Eggs", slot: "breakfast", kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5 },
  { label: "1 Banana", slot: "snack", kcal: 105, protein_g: 1.3, carbs_g: 26.9, fat_g: 0.4 },
  { label: "1 Scoop Whey", slot: "snack", kcal: 111, protein_g: 24.6, carbs_g: 1.2, fat_g: 0.6 },
  { label: "1 Katori Dahi", slot: "lunch", kcal: 61, protein_g: 3.5, carbs_g: 4.7, fat_g: 3.3 },
];

const SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;
const FOOD_CATEGORIES = ["All", "Fruit", "Staple", "Protein", "Dairy", "Snacks", "Drink"] as const;
const QTY_PRESETS = [0.5, 1, 1.5, 2];
const RECIPE_FRACTIONS = [
  { label: "¼", val: "0.25" },
  { label: "½", val: "0.5" },
  { label: "¾", val: "0.75" },
  { label: "1", val: "1" },
  { label: "1.5", val: "1.5" },
  { label: "2", val: "2" },
];

function formatTodayLabel(dateStr?: string): string {
  const d = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function getAvailableUnits(food: Ingredient): { unit: string; grams: number }[] {
  const entries = Object.entries(food.unit_grams || {})
    .filter(([, g]) => typeof g === "number" && g > 0)
    .map(([unit, grams]) => ({ unit, grams }));
  if (!entries.some((e) => e.unit === "g")) {
    entries.push({ unit: "g", grams: 1 });
  }
  return entries;
}

function defaultUnitForFood(food: Ingredient): { unit: string; grams: number } {
  const units = getAvailableUnits(food);
  const preferredOrder = ["piece", "katori", "serving", "glass", "cup", "handful", "scoop", "tbsp", "slice"];
  for (const pref of preferredOrder) {
    const match = units.find((u) => u.unit.toLowerCase() === pref);
    if (match) return match;
  }
  return units[0] || { unit: "g", grams: 1 };
}

function computeFoodMacros(food: Ingredient, qty: number, gramsPerUnit: number) {
  const totalGrams = Math.max(0, qty * gramsPerUnit);
  const factor = totalGrams / 100;
  return {
    grams: Math.round(totalGrams),
    kcal: Math.round(food.kcal_per_100g * factor * 10) / 10,
    protein_g: Math.round(food.protein_per_100g * factor * 10) / 10,
    carbs_g: Math.round(food.carbs_per_100g * factor * 10) / 10,
    fat_g: Math.round(food.fat_per_100g * factor * 10) / 10,
    fiber_g: Math.round(food.fiber_per_100g * factor * 10) / 10,
  };
}

export default function TodayMacrosScreen() {
  const router = useRouter();
  const initialSummary = getCachedDailySummarySync();
  const [summary, setSummary] = useState<DailySummary | null>(initialSummary);
  const [loading, setLoading] = useState(!initialSummary);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState("");

  // Standard Meal Logger Modal
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<"search" | "recipes" | "manual">("search");
  const [catalog, setCatalog] = useState<Ingredient[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [myRecipes, setMyRecipes] = useState<DishSummary[]>(getCachedDishesSync() || []);
  const [foodQuery, setFoodQuery] = useState("");
  const [foodCategory, setFoodCategory] = useState<(typeof FOOD_CATEGORIES)[number]>("All");
  const [qSlot, setQSlot] = useState<(typeof SLOTS)[number]>("lunch");

  // Selected everyday food from catalog
  const [selectedFood, setSelectedFood] = useState<Ingredient | null>(null);
  const [foodUnit, setFoodUnit] = useState<{ unit: string; grams: number }>({ unit: "piece", grams: 100 });
  const [foodQtyText, setFoodQtyText] = useState("1");

  // AI-estimated arbitrary food (for literally ANY dish/food not in catalog)
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState("");
  const [estimatedFood, setEstimatedFood] = useState<{
    label: string;
    serving_note: string;
    macros: Macros;
  } | null>(null);
  const [estQtyText, setEstQtyText] = useState("1");

  // Selected saved recipe to log from Today
  const [selectedRecipe, setSelectedRecipe] = useState<DishSummary | null>(null);
  const [recipeServingsText, setRecipeServingsText] = useState("1");

  // Manual entry fallback
  const [qLabel, setQLabel] = useState("");
  const [qKcal, setQKcal] = useState("250");
  const [qProtein, setQProtein] = useState("15");
  const [qCarbs, setQCarbs] = useState("25");
  const [qFat, setQFat] = useState("8");

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2400);
  }

  const load = useCallback(
    async (isRefresh = false) => {
      const tok = await getAuthToken();
      if (!tok) {
        setLoading(false);
        setRefreshing(false);
        router.replace("/auth");
        return;
      }

      if (!summary) {
        const disk = await hydrateCachedDailySummary();
        if (disk) {
          setSummary(disk);
          setLoading(false);
        }
      }

      if (isRefresh) setRefreshing(true);
      try {
        const res = await api.getDailySummary();
        setSummary(res);
      } catch (err) {
        if (err instanceof Error && err.message.toLowerCase().includes("authorization")) {
          router.replace("/auth");
          return;
        }
      }
      setLoading(false);
      setRefreshing(false);
    },
    [router, summary]
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Pre-warm direct foods catalog & saved recipes when logger opens
  useEffect(() => {
    if (!pickerOpen) return;
    let active = true;
    if (catalog.length === 0) {
      setCatalogLoading(true);
      api
        .getAllIngredients()
        .then((items) => {
          if (active) setCatalog(items);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setCatalogLoading(false);
        });
    }
    hydrateCachedDishes().then((cached) => {
      if (active && cached) setMyRecipes(cached);
    });
    api
      .listDishes()
      .then((res) => {
        if (active && res.dishes) setMyRecipes(res.dishes);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pickerOpen, catalog.length]);

  const filteredFoods = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (foodCategory !== "All" && item.category.toLowerCase() !== foodCategory.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      if (item.name.toLowerCase().includes(q)) return true;
      if ((item.aliases || []).some((a) => a.toLowerCase().includes(q))) return true;
      return item.category.toLowerCase().includes(q);
    });
  }, [catalog, foodQuery, foodCategory]);

  function openFoodPicker(initialSlot?: (typeof SLOTS)[number]) {
    if (initialSlot) setQSlot(initialSlot);
    setSelectedFood(null);
    setEstimatedFood(null);
    setSelectedRecipe(null);
    setEstimateError("");
    setFoodQuery("");
    setPickerTab("search");
    setPickerOpen(true);
  }

  function handleSelectFood(food: Ingredient) {
    const def = defaultUnitForFood(food);
    setSelectedFood(food);
    setEstimatedFood(null);
    setSelectedRecipe(null);
    setFoodUnit(def);
    setFoodQtyText(def.unit === "g" ? "100" : "1");
  }

  async function handleEstimateAnyFood() {
    const q = foodQuery.trim();
    if (q.length < 2) return;
    setEstimating(true);
    setEstimateError("");
    try {
      const res = await api.estimateFood(q);
      setEstimatedFood(res);
      setEstQtyText("1");
    } catch (err) {
      setEstimateError(err instanceof Error ? err.message : "Could not estimate that food.");
    } finally {
      setEstimating(false);
    }
  }

  async function handleLogSelectedFood() {
    if (!selectedFood) return;
    const qty = Math.max(0.1, Number(foodQtyText.replace(",", ".")) || 0);
    const calc = computeFoodMacros(selectedFood, qty, foodUnit.grams);
    const unitLabel = foodUnit.unit === "g" ? `${Math.round(qty)}g` : `${qty} ${foodUnit.unit}`;
    const label = `${selectedFood.name} (${unitLabel})`;
    try {
      await api.logMeal({
        meal_slot: qSlot,
        servings: 1,
        label,
        macros: {
          kcal: calc.kcal,
          protein_g: calc.protein_g,
          carbs_g: calc.carbs_g,
          fat_g: calc.fat_g,
          fiber_g: calc.fiber_g,
        },
      });
      setPickerOpen(false);
      setSelectedFood(null);
      await load(true);
      showToast(`Logged ${selectedFood.name} · +${Math.round(calc.kcal)} kcal`);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to log food");
    }
  }

  async function handleLogEstimatedFood() {
    if (!estimatedFood) return;
    const mult = Math.max(0.1, Number(estQtyText.replace(",", ".")) || 1);
    const kcal = Math.round(estimatedFood.macros.kcal * mult);
    try {
      await api.logMeal({
        meal_slot: qSlot,
        servings: mult,
        label: estimatedFood.label,
        macros: {
          kcal: Math.round(estimatedFood.macros.kcal * mult * 10) / 10,
          protein_g: Math.round(estimatedFood.macros.protein_g * mult * 10) / 10,
          carbs_g: Math.round(estimatedFood.macros.carbs_g * mult * 10) / 10,
          fat_g: Math.round(estimatedFood.macros.fat_g * mult * 10) / 10,
          fiber_g: Math.round((estimatedFood.macros.fiber_g || 0) * mult * 10) / 10,
        },
      });
      setPickerOpen(false);
      setEstimatedFood(null);
      await load(true);
      showToast(`Logged ${estimatedFood.label} · +${kcal} kcal`);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to log food");
    }
  }

  async function handleLogSelectedRecipe() {
    if (!selectedRecipe) return;
    const srv = Math.max(0.1, Number(recipeServingsText.replace(",", ".")) || 1);
    const kcal = Math.round(selectedRecipe.per_serving_macros.kcal * srv);
    try {
      await api.logMeal({
        meal_slot: qSlot,
        version_id: selectedRecipe.head_version_id || undefined,
        servings: srv,
        label: selectedRecipe.title,
        macros: selectedRecipe.head_version_id
          ? undefined
          : {
              kcal: selectedRecipe.per_serving_macros.kcal * srv,
              protein_g: selectedRecipe.per_serving_macros.protein_g * srv,
              carbs_g: selectedRecipe.per_serving_macros.carbs_g * srv,
              fat_g: selectedRecipe.per_serving_macros.fat_g * srv,
              fiber_g: (selectedRecipe.per_serving_macros.fiber_g || 0) * srv,
            },
      });
      setPickerOpen(false);
      setSelectedRecipe(null);
      await load(true);
      showToast(`Logged ${selectedRecipe.title} · +${kcal} kcal`);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to log recipe");
    }
  }

  async function handlePreset(p: (typeof QUICK_PRESETS)[number]) {
    try {
      await api.logMeal({
        meal_slot: p.slot,
        servings: 1,
        label: p.label,
        macros: { kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g, fiber_g: 0 },
      });
      await load(true);
      showToast(`Logged ${p.label} · +${p.kcal} kcal`);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to log item");
    }
  }

  async function handleManualAdd() {
    if (!qLabel.trim()) {
      Alert.alert("Name required", "Enter what you ate (e.g. Protein Bar).");
      return;
    }
    const label = qLabel.trim();
    const kcalVal = Number(qKcal) || 0;
    try {
      await api.logMeal({
        meal_slot: qSlot,
        servings: 1,
        label,
        macros: {
          kcal: kcalVal,
          protein_g: Number(qProtein) || 0,
          carbs_g: Number(qCarbs) || 0,
          fat_g: Number(qFat) || 0,
          fiber_g: 0,
        },
      });
      setQLabel("");
      setPickerOpen(false);
      await load(true);
      showToast(`Logged ${label} · +${kcalVal} kcal`);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to add food");
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteMealLog(id);
      await load(true);
    } catch {}
  }

  if (loading && !summary) {
    return (
      <SafeAreaView style={styles.center} edges={["top"]}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </SafeAreaView>
    );
  }

  if (!summary) {
    return (
      <SafeAreaView style={styles.center} edges={["top"]}>
        <Text style={{ color: Colors.inkSecondary, textAlign: "center" }}>
          Could not load today&apos;s macros.
        </Text>
      </SafeAreaView>
    );
  }

  const kcalPct =
    summary.targets.daily_kcal_target > 0
      ? Math.min(100, (summary.consumed.kcal / summary.targets.daily_kcal_target) * 100)
      : 0;

  const maxTrend = Math.max(
    summary.targets.daily_kcal_target,
    ...summary.trend_7d.map((t) => t.kcal)
  );

  const selectedQty = Math.max(0.1, Number(foodQtyText.replace(",", ".")) || 0);
  const selectedCalc = selectedFood
    ? computeFoodMacros(selectedFood, selectedQty, foodUnit.grams)
    : null;
  const estMult = Math.max(0.1, Number(estQtyText.replace(",", ".")) || 1);
  const recSrv = Math.max(0.1, Number(recipeServingsText.replace(",", ".")) || 1);

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={Colors.primary}
          />
        }
      >
        {/* Stitch Top Header: Today + Date */}
        <View style={styles.topHeader}>
          <Text style={styles.pageTitle}>Today</Text>
          <Text style={styles.dateText}>{formatTodayLabel(summary.date)}</Text>
        </View>

        {toast ? (
          <View style={styles.toast}>
            <Ionicons name="checkmark-circle" size={16} color={Colors.primary} />
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}

        {/* Stitch Daily Summary Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.heroLabel}>Remaining Today</Text>
            <Text style={styles.eatenText}>
              {Math.round(summary.consumed.kcal).toLocaleString()} /{" "}
              {Math.round(summary.targets.daily_kcal_target).toLocaleString()}
            </Text>
          </View>

          <Text style={styles.heroNumber}>
            {Math.round(summary.remaining.kcal).toLocaleString()} kcal
          </Text>

          <View style={styles.bigTrack}>
            <View
              style={[
                styles.bigFill,
                { width: `${kcalPct}%`, backgroundColor: Colors.primary },
              ]}
            />
          </View>

          <View style={styles.macroGrid}>
            {[
              {
                name: "Protein",
                cur: summary.consumed.protein_g,
                target: summary.targets.protein_target_g,
                color: Colors.proteinBar,
              },
              {
                name: "Carbs",
                cur: summary.consumed.carbs_g,
                target: summary.targets.carbs_target_g,
                color: Colors.carbsBar,
              },
              {
                name: "Fat",
                cur: summary.consumed.fat_g,
                target: summary.targets.fat_target_g,
                color: Colors.fatBar,
              },
            ].map((m) => {
              const pct = m.target > 0 ? Math.min(100, (m.cur / m.target) * 100) : 0;
              return (
                <View key={m.name} style={styles.macroCol}>
                  <Text style={styles.macroName}>{m.name}</Text>
                  <Text style={styles.macroStat}>
                    {Math.round(m.cur)}/{Math.round(m.target)}g
                  </Text>
                  <View style={styles.smallTrack}>
                    <View
                      style={[
                        styles.smallFill,
                        { width: `${pct}%`, backgroundColor: m.color },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* Primary Standard Meal Logger CTA Bar */}
        <Pressable style={styles.logFoodBar} onPress={() => openFoodPicker()}>
          <Ionicons name="search-outline" size={18} color={Colors.primary} />
          <Text style={styles.logFoodBarText}>Log any food, fruit, snack, or recipe...</Text>
          <View style={styles.logFoodPlus}>
            <Ionicons name="add" size={16} color={Colors.white} />
          </View>
        </Pressable>

        {/* 1-Tap Quick Add Chips */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Quick Add</Text>
        </View>

        <View style={styles.chipGrid}>
          {QUICK_PRESETS.map((p) => (
            <Pressable
              key={p.label}
              style={({ pressed }) => [styles.quickChip, pressed && { opacity: 0.85 }]}
              onPress={() => handlePreset(p)}
            >
              <Text style={styles.quickChipText}>{p.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* Standard Meal-Slot Breakdown (Breakfast / Lunch / Dinner / Snack) */}
        <View style={{ gap: 10 }}>
          <Text style={styles.sectionTitle}>Today&apos;s Meals</Text>
          {SLOTS.map((slot) => {
            const slotMeals = summary.meals.filter((m) => m.meal_slot === slot);
            const slotKcal = Math.round(
              slotMeals.reduce((acc, m) => acc + (m.snapshot_macros.kcal || 0), 0)
            );
            const title = slot.charAt(0).toUpperCase() + slot.slice(1);
            return (
              <View key={slot} style={styles.slotSectionCard}>
                <View style={styles.slotSectionHeader}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={styles.slotSectionTitle}>{title}</Text>
                    {slotKcal > 0 ? (
                      <Text style={styles.slotSectionKcal}>{slotKcal} kcal</Text>
                    ) : null}
                  </View>
                  <Pressable
                    style={styles.slotAddBtn}
                    onPress={() => openFoodPicker(slot)}
                    hitSlop={8}
                  >
                    <Ionicons name="add" size={15} color={Colors.primary} />
                    <Text style={styles.slotAddText}>Add</Text>
                  </Pressable>
                </View>

                {slotMeals.length > 0 ? (
                  <View style={styles.slotMealsList}>
                    {slotMeals.map((m) => (
                      <View key={m.id} style={styles.mealItemRow}>
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.mealTitle} numberOfLines={1}>
                            {m.label}
                          </Text>
                          <Text style={styles.mealMacros}>
                            {m.servings !== 1 ? `${m.servings} srv · ` : ""}
                            {Math.round(m.snapshot_macros.kcal)} kcal ·{" "}
                            {Math.round(m.snapshot_macros.protein_g)}g P
                          </Text>
                        </View>
                        <Pressable onPress={() => handleDelete(m.id)} hitSlop={10}>
                          <Ionicons name="trash-outline" size={17} color={Colors.inkMuted} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        {/* Compact 7-Day Consistency */}
        <View style={styles.trendCard}>
          <Text style={styles.sectionTitle}>Last 7 Days</Text>
          <View style={styles.trendRow}>
            {summary.trend_7d.map((pt) => {
              const pct = maxTrend > 0 ? Math.min(100, (pt.kcal / maxTrend) * 100) : 0;
              const isToday = pt.date === summary.date;
              return (
                <View key={pt.date} style={styles.trendCol}>
                  <Text style={styles.trendNum}>{pt.kcal > 0 ? Math.round(pt.kcal) : ""}</Text>
                  <View style={styles.trendTrack}>
                    <View
                      style={[
                        styles.trendBar,
                        {
                          height: `${Math.max(pct, pt.kcal > 0 ? 8 : 0)}%`,
                          backgroundColor: isToday ? Colors.primary : "#B7CEBF",
                        },
                      ]}
                    />
                  </View>
                  <Text style={[styles.trendDay, isToday && { color: Colors.ink, fontWeight: "700" }]}>
                    {pt.date.slice(8)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {/* STANDARD MEAL LOGGER MODAL (Search Any Food + AI Estimate + My Recipes + Manual) */}
      <Modal
        visible={pickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setPickerOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.rowBetween}>
              <Text style={styles.sheetTitle} numberOfLines={1}>
                {selectedFood
                  ? selectedFood.name
                  : estimatedFood
                  ? estimatedFood.label
                  : selectedRecipe
                  ? selectedRecipe.title
                  : "Log Food or Meal"}
              </Text>
              <Pressable onPress={() => setPickerOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={Colors.inkSecondary} />
              </Pressable>
            </View>

            {/* 3-Tab Standard Logger Switcher */}
            {!selectedFood && !estimatedFood && !selectedRecipe ? (
              <View style={styles.modeSwitch}>
                {[
                  { key: "search", label: "Any Food" },
                  { key: "recipes", label: "My Recipes" },
                  { key: "manual", label: "Manual" },
                ].map((t) => (
                  <Pressable
                    key={t.key}
                    style={[styles.modeBtn, pickerTab === t.key && styles.modeBtnActive]}
                    onPress={() => setPickerTab(t.key as "search" | "recipes" | "manual")}
                  >
                    <Text
                      style={[styles.modeBtnText, pickerTab === t.key && styles.modeBtnTextActive]}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {/* DETAIL VIEW 1: SELECTED CATALOG FOOD */}
            {selectedFood && selectedCalc ? (
              <View style={{ gap: 12 }}>
                <Pressable style={styles.backToSearch} onPress={() => setSelectedFood(null)}>
                  <Ionicons name="arrow-back" size={15} color={Colors.primary} />
                  <Text style={styles.backToSearchText}>Back to search</Text>
                </Pressable>

                <Text style={styles.fieldLabel}>Meal</Text>
                <View style={styles.slotRow}>
                  {SLOTS.map((s) => (
                    <Pressable
                      key={s}
                      style={[styles.slotPill, qSlot === s && styles.slotPillActive]}
                      onPress={() => setQSlot(s)}
                    >
                      <Text style={[styles.slotText, qSlot === s && { color: Colors.white }]}>
                        {s.charAt(0).toUpperCase() + s.slice(1)}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>Unit</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {getAvailableUnits(selectedFood).map((u) => {
                    const active = foodUnit.unit === u.unit;
                    return (
                      <Pressable
                        key={u.unit}
                        style={[styles.unitChip, active && styles.unitChipActive]}
                        onPress={() => {
                          setFoodUnit(u);
                          setFoodQtyText(u.unit === "g" ? "100" : "1");
                        }}
                      >
                        <Text style={[styles.unitChipText, active && { color: Colors.white }]}>
                          {u.unit} {u.unit !== "g" ? `(${u.grams}g)` : ""}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={styles.fieldLabel}>Quantity</Text>
                <View style={styles.qtyRow}>
                  {(foodUnit.unit === "g" ? [50, 100, 150, 200] : QTY_PRESETS).map((val) => {
                    const active = Math.abs(selectedQty - val) < 0.01;
                    return (
                      <Pressable
                        key={val}
                        style={[styles.qtyChip, active && styles.qtyChipActive]}
                        onPress={() => setFoodQtyText(String(val))}
                      >
                        <Text style={[styles.qtyChipText, active && { color: Colors.white }]}>
                          {val === 0.5 ? "½" : String(val)}
                        </Text>
                      </Pressable>
                    );
                  })}
                  <TextInput
                    style={styles.qtyInput}
                    keyboardType="decimal-pad"
                    value={foodQtyText}
                    onChangeText={setFoodQtyText}
                  />
                </View>

                <View style={styles.liveMacroBar}>
                  <Text style={styles.liveMacroTitle}>
                    {Math.round(selectedCalc.kcal)} kcal · {Math.round(selectedCalc.protein_g)}g P ·{" "}
                    {Math.round(selectedCalc.carbs_g)}g C · {Math.round(selectedCalc.fat_g)}g F
                  </Text>
                  <Text style={styles.liveMacroSub}>≈ {selectedCalc.grams}g total</Text>
                </View>

                <Pressable style={styles.primaryBtn} onPress={handleLogSelectedFood}>
                  <Text style={styles.primaryBtnText}>
                    Log {selectedFood.name} · {Math.round(selectedCalc.kcal)} kcal
                  </Text>
                </Pressable>
              </View>
            ) : estimatedFood ? (
              /* DETAIL VIEW 2: AI-ESTIMATED ARBITRARY FOOD */
              <View style={{ gap: 12 }}>
                <Pressable style={styles.backToSearch} onPress={() => setEstimatedFood(null)}>
                  <Ionicons name="arrow-back" size={15} color={Colors.primary} />
                  <Text style={styles.backToSearchText}>Back to search</Text>
                </Pressable>

                <Text style={styles.fieldLabel}>Meal</Text>
                <View style={styles.slotRow}>
                  {SLOTS.map((s) => (
                    <Pressable
                      key={s}
                      style={[styles.slotPill, qSlot === s && styles.slotPillActive]}
                      onPress={() => setQSlot(s)}
                    >
                      <Text style={[styles.slotText, qSlot === s && { color: Colors.white }]}>
                        {s.charAt(0).toUpperCase() + s.slice(1)}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>Portion Multiplier</Text>
                <View style={styles.qtyRow}>
                  {QTY_PRESETS.map((val) => {
                    const active = Math.abs(estMult - val) < 0.01;
                    return (
                      <Pressable
                        key={val}
                        style={[styles.qtyChip, active && styles.qtyChipActive]}
                        onPress={() => setEstQtyText(String(val))}
                      >
                        <Text style={[styles.qtyChipText, active && { color: Colors.white }]}>
                          {val === 0.5 ? "½" : `${val}×`}
                        </Text>
                      </Pressable>
                    );
                  })}
                  <TextInput
                    style={styles.qtyInput}
                    keyboardType="decimal-pad"
                    value={estQtyText}
                    onChangeText={setEstQtyText}
                  />
                </View>

                <View style={styles.liveMacroBar}>
                  <Text style={styles.liveMacroTitle}>
                    {Math.round(estimatedFood.macros.kcal * estMult)} kcal ·{" "}
                    {Math.round(estimatedFood.macros.protein_g * estMult)}g P ·{" "}
                    {Math.round(estimatedFood.macros.carbs_g * estMult)}g C ·{" "}
                    {Math.round(estimatedFood.macros.fat_g * estMult)}g F
                  </Text>
                  {estimatedFood.serving_note ? (
                    <Text style={styles.liveMacroSub}>{estimatedFood.serving_note}</Text>
                  ) : null}
                </View>

                <Pressable style={styles.primaryBtn} onPress={handleLogEstimatedFood}>
                  <Text style={styles.primaryBtnText}>
                    Log Meal · {Math.round(estimatedFood.macros.kcal * estMult)} kcal
                  </Text>
                </Pressable>
              </View>
            ) : selectedRecipe ? (
              /* DETAIL VIEW 3: LOG SAVED RECIPE FROM TODAY */
              <View style={{ gap: 12 }}>
                <Pressable style={styles.backToSearch} onPress={() => setSelectedRecipe(null)}>
                  <Ionicons name="arrow-back" size={15} color={Colors.primary} />
                  <Text style={styles.backToSearchText}>Back to recipes</Text>
                </Pressable>

                <Text style={styles.fieldLabel}>Meal</Text>
                <View style={styles.slotRow}>
                  {SLOTS.map((s) => (
                    <Pressable
                      key={s}
                      style={[styles.slotPill, qSlot === s && styles.slotPillActive]}
                      onPress={() => setQSlot(s)}
                    >
                      <Text style={[styles.slotText, qSlot === s && { color: Colors.white }]}>
                        {s.charAt(0).toUpperCase() + s.slice(1)}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>Servings</Text>
                <View style={styles.qtyRow}>
                  {RECIPE_FRACTIONS.map((f) => {
                    const active = Math.abs(recSrv - Number(f.val)) < 0.01;
                    return (
                      <Pressable
                        key={f.val}
                        style={[styles.qtyChip, active && styles.qtyChipActive]}
                        onPress={() => setRecipeServingsText(f.val)}
                      >
                        <Text style={[styles.qtyChipText, active && { color: Colors.white }]}>
                          {f.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <TextInput
                  style={styles.input}
                  keyboardType="decimal-pad"
                  value={recipeServingsText}
                  onChangeText={setRecipeServingsText}
                  placeholder="Custom servings (e.g. 0.5, 1.25)"
                  placeholderTextColor={Colors.inkMuted}
                />

                <View style={styles.liveMacroBar}>
                  <Text style={styles.liveMacroTitle}>
                    {Math.round(selectedRecipe.per_serving_macros.kcal * recSrv)} kcal ·{" "}
                    {Math.round(selectedRecipe.per_serving_macros.protein_g * recSrv)}g P ·{" "}
                    {Math.round(selectedRecipe.per_serving_macros.carbs_g * recSrv)}g C ·{" "}
                    {Math.round(selectedRecipe.per_serving_macros.fat_g * recSrv)}g F
                  </Text>
                </View>

                <Pressable style={styles.primaryBtn} onPress={handleLogSelectedRecipe}>
                  <Text style={styles.primaryBtnText}>
                    Log {recSrv} srv · {Math.round(selectedRecipe.per_serving_macros.kcal * recSrv)} kcal
                  </Text>
                </Pressable>
              </View>
            ) : pickerTab === "search" ? (
              /* TAB 1: SEARCH ANY FOOD (LOCAL CATALOG + LIVE AI ESTIMATOR FOR ANYTHING) */
              <View style={{ gap: 10 }}>
                <View style={styles.searchBox}>
                  <Ionicons name="search-outline" size={16} color={Colors.inkMuted} />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Type anything: banana, 2 aloo paratha, biryani..."
                    placeholderTextColor={Colors.inkMuted}
                    value={foodQuery}
                    onChangeText={(t) => {
                      setFoodQuery(t);
                      setEstimateError("");
                    }}
                    returnKeyType="search"
                    onSubmitEditing={handleEstimateAnyFood}
                  />
                  {foodQuery ? (
                    <Pressable onPress={() => setFoodQuery("")} hitSlop={8}>
                      <Ionicons name="close-circle" size={16} color={Colors.inkMuted} />
                    </Pressable>
                  ) : null}
                </View>

                {/* Smart AI Estimator CTA whenever user types 2+ chars */}
                {foodQuery.trim().length >= 2 ? (
                  <Pressable
                    style={styles.aiLookupCard}
                    onPress={handleEstimateAnyFood}
                    disabled={estimating}
                  >
                    <View style={styles.aiLookupIcon}>
                      {estimating ? (
                        <ActivityIndicator size="small" color={Colors.primary} />
                      ) : (
                        <Ionicons name="sparkles-outline" size={17} color={Colors.primary} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.aiLookupTitle} numberOfLines={1}>
                        {estimating
                          ? `Estimating "${foodQuery.trim()}"...`
                          : `Look up "${foodQuery.trim()}"`}
                      </Text>
                      <Text style={styles.aiLookupSub}>
                        Instant nutrition for any Indian or global food
                      </Text>
                    </View>
                    <Ionicons name="arrow-forward" size={16} color={Colors.primary} />
                  </Pressable>
                ) : null}

                {estimateError ? (
                  <Text style={styles.errorText}>{estimateError}</Text>
                ) : null}

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6 }}
                >
                  {FOOD_CATEGORIES.map((cat) => {
                    const active = foodCategory === cat;
                    return (
                      <Pressable
                        key={cat}
                        style={[styles.catChip, active && styles.catChipActive]}
                        onPress={() => setFoodCategory(cat)}
                      >
                        <Text style={[styles.catChipText, active && { color: Colors.white }]}>
                          {cat}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {catalogLoading ? (
                  <View style={{ paddingVertical: 28, alignItems: "center" }}>
                    <ActivityIndicator size="small" color={Colors.primary} />
                  </View>
                ) : (
                  <ScrollView style={styles.foodList} keyboardShouldPersistTaps="handled">
                    {filteredFoods.slice(0, 40).map((food) => {
                      const def = defaultUnitForFood(food);
                      const sampleQty = def.unit === "g" ? 100 : 1;
                      const preview = computeFoodMacros(food, sampleQty, def.grams);
                      return (
                        <Pressable
                          key={food.id}
                          style={styles.foodRow}
                          onPress={() => handleSelectFood(food)}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={styles.foodName} numberOfLines={1}>
                              {food.name}
                            </Text>
                            <Text style={styles.foodMeta}>
                              {sampleQty === 100 && def.unit === "g" ? "100g" : `1 ${def.unit}`} ·{" "}
                              {Math.round(preview.kcal)} kcal · {Math.round(preview.protein_g)}g P
                            </Text>
                          </View>
                          <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
                        </Pressable>
                      );
                    })}
                    {filteredFoods.length === 0 ? (
                      <Text style={[styles.emptyText, { textAlign: "center", paddingVertical: 14 }]}>
                        Tap &quot;Look up&quot; above to calculate nutrition for any food!
                      </Text>
                    ) : null}
                  </ScrollView>
                )}
              </View>
            ) : pickerTab === "recipes" ? (
              /* TAB 2: MY SAVED FORKLAB RECIPES */
              <ScrollView style={styles.foodList} keyboardShouldPersistTaps="handled">
                {myRecipes.length === 0 ? (
                  <Text style={[styles.emptyText, { textAlign: "center", paddingVertical: 24 }]}>
                    No saved recipes yet — add one in the Recipes tab.
                  </Text>
                ) : (
                  myRecipes.map((dish) => (
                    <Pressable
                      key={dish.id}
                      style={styles.foodRow}
                      onPress={() => {
                        setSelectedRecipe(dish);
                        setRecipeServingsText("1");
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.foodName} numberOfLines={1}>
                          {dish.title}
                        </Text>
                        <Text style={styles.foodMeta}>
                          1 serving · {Math.round(dish.per_serving_macros.kcal)} kcal ·{" "}
                          {Math.round(dish.per_serving_macros.protein_g)}g P
                        </Text>
                      </View>
                      <Ionicons name="add-circle-outline" size={20} color={Colors.primary} />
                    </Pressable>
                  ))
                )}
              </ScrollView>
            ) : (
              /* TAB 3: MANUAL FALLBACK FOR PACKAGED LABEL NUMBERS */
              <View style={{ gap: 10 }}>
                <Text style={styles.fieldLabel}>Food Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. Packaged Protein Bar"
                  placeholderTextColor={Colors.inkMuted}
                  value={qLabel}
                  onChangeText={setQLabel}
                />

                <Text style={styles.fieldLabel}>Meal</Text>
                <View style={styles.slotRow}>
                  {SLOTS.map((s) => (
                    <Pressable
                      key={s}
                      style={[styles.slotPill, qSlot === s && styles.slotPillActive]}
                      onPress={() => setQSlot(s)}
                    >
                      <Text style={[styles.slotText, qSlot === s && { color: Colors.white }]}>
                        {s.charAt(0).toUpperCase() + s.slice(1)}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <View style={styles.macroInputs}>
                  <View style={styles.macroField}>
                    <Text style={styles.fieldLabel}>Calories</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={qKcal}
                      onChangeText={setQKcal}
                    />
                  </View>
                  <View style={styles.macroField}>
                    <Text style={styles.fieldLabel}>Protein (g)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={qProtein}
                      onChangeText={setQProtein}
                    />
                  </View>
                  <View style={styles.macroField}>
                    <Text style={styles.fieldLabel}>Carbs (g)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={qCarbs}
                      onChangeText={setQCarbs}
                    />
                  </View>
                  <View style={styles.macroField}>
                    <Text style={styles.fieldLabel}>Fat (g)</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="numeric"
                      value={qFat}
                      onChangeText={setQFat}
                    />
                  </View>
                </View>

                <Pressable style={styles.primaryBtn} onPress={handleManualAdd}>
                  <Text style={styles.primaryBtnText}>Add to Today</Text>
                </Pressable>
              </View>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: 18, paddingTop: 10, gap: 15, paddingBottom: 38 },
  center: { flex: 1, backgroundColor: Colors.bg, alignItems: "center", justifyContent: "center", padding: 24 },
  topHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  pageTitle: {
    fontFamily: Fonts.sans,
    fontSize: 24,
    fontWeight: "800",
    color: Colors.ink,
    letterSpacing: -0.4,
  },
  dateText: {
    fontSize: 13,
    fontWeight: "500",
    color: Colors.inkSecondary,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.primarySoft,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  toastText: { fontSize: 13, fontWeight: "700", color: Colors.primary },
  heroCard: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 18,
    gap: 12,
    ...CardShadow,
  },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  heroLabel: { fontSize: 12.5, fontWeight: "600", color: Colors.inkSecondary },
  eatenText: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "600", color: Colors.inkSecondary },
  heroNumber: {
    fontFamily: Fonts.sans,
    fontSize: 30,
    fontWeight: "800",
    color: Colors.ink,
    letterSpacing: -0.6,
  },
  bigTrack: {
    height: 7,
    borderRadius: 999,
    backgroundColor: Colors.subtle,
    overflow: "hidden",
  },
  bigFill: { height: "100%", borderRadius: 999 },
  macroGrid: { flexDirection: "row", gap: 14, marginTop: 4 },
  macroCol: { flex: 1, gap: 4 },
  macroName: { fontSize: 11.5, fontWeight: "600", color: Colors.inkSecondary },
  macroStat: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.ink },
  smallTrack: { height: 5, borderRadius: 999, backgroundColor: Colors.subtle, overflow: "hidden", marginTop: 2 },
  smallFill: { height: "100%", borderRadius: 999 },
  logFoodBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    paddingHorizontal: 14,
    paddingVertical: 11,
    ...CardShadow,
  },
  logFoodBarText: { flex: 1, fontSize: 13.5, color: Colors.inkSecondary, fontWeight: "500" },
  logFoodPlus: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionTitle: { fontFamily: Fonts.sans, fontSize: 16, fontWeight: "700", color: Colors.ink },
  chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  quickChip: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    ...CardShadow,
  },
  quickChipText: { fontSize: 12.5, fontWeight: "600", color: Colors.ink },
  slotSectionCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 14,
    gap: 10,
    ...CardShadow,
  },
  slotSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  slotSectionTitle: { fontSize: 15, fontWeight: "700", color: Colors.ink },
  slotSectionKcal: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.primary },
  slotAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  slotAddText: { fontSize: 12, fontWeight: "700", color: Colors.primary },
  slotMealsList: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderSoft,
    paddingTop: 8,
    gap: 10,
  },
  mealItemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  mealTitle: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  mealMacros: { fontSize: 12, color: Colors.inkSecondary, fontWeight: "500" },
  emptyText: { fontSize: 13, color: Colors.inkMuted },
  trendCard: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 16,
    gap: 12,
    ...CardShadow,
  },
  trendRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", height: 112, gap: 6 },
  trendCol: { flex: 1, alignItems: "center", gap: 4 },
  trendNum: { fontFamily: Fonts.mono, fontSize: 9, color: Colors.inkMuted, height: 12 },
  trendTrack: {
    width: "70%",
    height: 76,
    backgroundColor: Colors.subtle,
    borderRadius: 7,
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  trendBar: { width: "100%", borderRadius: 7 },
  trendDay: { fontFamily: Fonts.mono, fontSize: 11, color: Colors.inkMuted },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(22, 30, 26, 0.45)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 12,
    maxHeight: "88%",
  },
  sheetTitle: { fontFamily: Fonts.sans, fontSize: 18, fontWeight: "800", color: Colors.ink, flex: 1 },
  modeSwitch: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 11,
    padding: 3,
    gap: 3,
  },
  modeBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: "center" },
  modeBtnActive: { backgroundColor: Colors.surface, ...CardShadow },
  modeBtnText: { fontSize: 12.5, fontWeight: "600", color: Colors.inkSecondary },
  modeBtnTextActive: { color: Colors.ink, fontWeight: "700" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.subtle,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 14, color: Colors.ink, padding: 0 },
  aiLookupCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.primarySoft,
    borderRadius: 12,
    padding: 11,
  },
  aiLookupIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  aiLookupTitle: { fontSize: 13.5, fontWeight: "700", color: Colors.primary },
  aiLookupSub: { fontSize: 11.5, color: Colors.inkSecondary, marginTop: 1 },
  errorText: { fontSize: 12.5, color: Colors.crimson, fontWeight: "600" },
  catChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  catChipActive: { backgroundColor: Colors.ink, borderColor: Colors.ink },
  catChipText: { fontSize: 12, fontWeight: "600", color: Colors.inkSecondary },
  foodList: { maxHeight: 280 },
  foodRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSoft,
  },
  foodName: { fontSize: 14.5, fontWeight: "700", color: Colors.ink },
  foodMeta: { fontSize: 12, color: Colors.inkSecondary, marginTop: 2 },
  backToSearch: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start" },
  backToSearchText: { fontSize: 13, fontWeight: "700", color: Colors.primary },
  unitChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.subtle,
  },
  unitChipActive: { backgroundColor: Colors.ink },
  unitChipText: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  qtyRow: { flexDirection: "row", alignItems: "center", gap: 7, flexWrap: "wrap" },
  qtyChip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: Colors.subtle,
  },
  qtyChipActive: { backgroundColor: Colors.primary },
  qtyChipText: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "700", color: Colors.ink },
  qtyInput: {
    flex: 1,
    minWidth: 64,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
    color: Colors.ink,
  },
  liveMacroBar: {
    backgroundColor: Colors.primarySoft,
    borderRadius: 12,
    padding: 12,
    alignItems: "center",
    gap: 2,
  },
  liveMacroTitle: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "700", color: Colors.primary },
  liveMacroSub: { fontSize: 11.5, color: Colors.inkSecondary },
  fieldLabel: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  input: {
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.ink,
  },
  slotRow: { flexDirection: "row", gap: 8 },
  slotPill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: Colors.subtle,
    alignItems: "center",
  },
  slotPillActive: { backgroundColor: Colors.primary },
  slotText: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  macroInputs: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  macroField: { width: "47.5%", gap: 4 },
  primaryBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  primaryBtnText: { color: Colors.white, fontSize: 14.5, fontWeight: "700" },
});
