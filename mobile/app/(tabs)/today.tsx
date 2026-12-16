import { useCallback, useState } from "react";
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
import { api, getAuthToken } from "@/lib/api";
import type { DailySummary } from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

const QUICK_PRESETS = [
  { label: "2 Boiled Eggs", sub: "143 kcal · 13g P", slot: "breakfast", kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5 },
  { label: "1 Scoop Whey", sub: "111 kcal · 25g P", slot: "snack", kcal: 111, protein_g: 24.6, carbs_g: 1.2, fat_g: 0.6 },
  { label: "1 Katori Dahi", sub: "92 kcal · 5g P", slot: "lunch", kcal: 92, protein_g: 5.3, carbs_g: 7.1, fat_g: 5.0 },
  { label: "Eating Out Meal", sub: "650 kcal · 24g P", slot: "dinner", kcal: 650, protein_g: 24, carbs_g: 68, fat_g: 28 },
];

const SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;

function formatTodayLabel(dateStr?: string): string {
  const d = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export default function TodayMacrosScreen() {
  const router = useRouter();
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState("");

  // Custom Food Modal state
  const [customOpen, setCustomOpen] = useState(false);
  const [qLabel, setQLabel] = useState("");
  const [qSlot, setQSlot] = useState<(typeof SLOTS)[number]>("snack");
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
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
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
    [router]
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function handlePreset(p: (typeof QUICK_PRESETS)[number]) {
    try {
      await api.logMeal({
        meal_slot: p.slot,
        servings: 1,
        label: p.label,
        macros: { kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g, fiber_g: 0 },
      });
      await load(true);
      showToast(`Added ${p.label} · +${p.kcal} kcal`);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to log item");
    }
  }

  async function handleQuickAdd() {
    if (!qLabel.trim()) {
      Alert.alert("Name required", "Enter what you ate (e.g. Masala Dosa).");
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
      setCustomOpen(false);
      await load(true);
      showToast(`Added ${label} · +${kcalVal} kcal`);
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

        {/* Stitch Quick Add Chips */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Quick Add</Text>
          <Pressable style={styles.customBtn} onPress={() => setCustomOpen(true)}>
            <Ionicons name="add" size={15} color={Colors.primary} />
            <Text style={styles.customBtnText}>Custom Food</Text>
          </Pressable>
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

        {/* Stitch Logged Meals */}
        <View style={{ gap: 10 }}>
          <Text style={styles.sectionTitle}>Logged Meals</Text>
          {summary.meals.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>No meals logged yet today.</Text>
            </View>
          ) : (
            summary.meals.map((m) => (
              <View key={m.id} style={styles.mealCard}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={styles.mealMetaRow}>
                    <View style={styles.slotBadge}>
                      <Text style={styles.slotBadgeText}>
                        {m.meal_slot.charAt(0).toUpperCase() + m.meal_slot.slice(1)}
                      </Text>
                    </View>
                    <Text style={styles.mealServings}>{m.servings} srv</Text>
                  </View>
                  <Text style={styles.mealTitle} numberOfLines={1}>
                    {m.label}
                  </Text>
                  <Text style={styles.mealMacros}>
                    {Math.round(m.snapshot_macros.kcal)} kcal ·{" "}
                    {Math.round(m.snapshot_macros.protein_g)}g P
                  </Text>
                </View>
                <Pressable onPress={() => handleDelete(m.id)} hitSlop={10}>
                  <Ionicons name="trash-outline" size={18} color={Colors.inkMuted} />
                </Pressable>
              </View>
            ))
          )}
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

      {/* Clean Custom Food Bottom Sheet Modal */}
      <Modal
        visible={customOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCustomOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setCustomOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.rowBetween}>
              <Text style={styles.sheetTitle}>Add Custom Food</Text>
              <Pressable onPress={() => setCustomOpen(false)}>
                <Ionicons name="close" size={22} color={Colors.inkSecondary} />
              </Pressable>
            </View>

            <Text style={styles.fieldLabel}>Food Name</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Masala Dosa or Banana Shake"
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

            <Pressable style={styles.primaryBtn} onPress={handleQuickAdd}>
              <Text style={styles.primaryBtnText}>Add to Today</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: 18, paddingTop: 10, gap: 16, paddingBottom: 38 },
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
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 2 },
  sectionTitle: { fontFamily: Fonts.sans, fontSize: 16, fontWeight: "700", color: Colors.ink },
  customBtn: { flexDirection: "row", alignItems: "center", gap: 3 },
  customBtnText: { fontSize: 13, fontWeight: "700", color: Colors.primary },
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
  emptyCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 18,
  },
  emptyText: { fontSize: 13, color: Colors.inkMuted },
  mealCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 14,
    gap: 12,
    ...CardShadow,
  },
  mealMetaRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  slotBadge: {
    backgroundColor: Colors.subtle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  slotBadgeText: { fontSize: 11, fontWeight: "700", color: Colors.inkSecondary },
  mealServings: { fontFamily: Fonts.mono, fontSize: 11.5, color: Colors.inkMuted },
  mealTitle: { fontSize: 15, fontWeight: "700", color: Colors.ink },
  mealMacros: { fontSize: 12.5, color: Colors.inkSecondary, fontWeight: "500" },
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
  },
  sheetTitle: { fontFamily: Fonts.sans, fontSize: 19, fontWeight: "800", color: Colors.ink },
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
  primaryBtnText: { color: Colors.white, fontSize: 15, fontWeight: "700" },
});
