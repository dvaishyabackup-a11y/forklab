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

export default function TodayMacrosScreen() {
  const router = useRouter();
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState("");

  // Clean Custom Food Modal state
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
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.terracotta} />
      </View>
    );
  }

  if (!summary) {
    return (
      <View style={styles.center}>
        <Text style={{ color: Colors.inkSecondary, textAlign: "center" }}>
          Could not load today&apos;s macros.
        </Text>
      </View>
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
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={Colors.terracotta}
          />
        }
      >
        {toast ? (
          <View style={styles.toast}>
            <Ionicons name="checkmark-circle" size={16} color={Colors.herb} />
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}

        {/* Hero Daily Allowance Card */}
        <View style={styles.heroCard}>
          <View style={styles.rowBetween}>
            <View>
              <Text style={styles.heroLabel}>REMAINING TODAY</Text>
              <Text style={styles.heroNumber}>
                {Math.round(summary.remaining.kcal)}{" "}
                <Text style={styles.heroUnit}>kcal</Text>
              </Text>
            </View>
            <View style={styles.eatenBadge}>
              <Text style={styles.eatenVal}>{Math.round(summary.consumed.kcal)}</Text>
              <Text style={styles.eatenLbl}>of {Math.round(summary.targets.daily_kcal_target)}</Text>
            </View>
          </View>

          <View style={styles.bigTrack}>
            <View
              style={[
                styles.bigFill,
                { width: `${kcalPct}%`, backgroundColor: Colors.terracotta },
              ]}
            />
          </View>

          <View style={styles.macroGrid}>
            {[
              {
                name: "Protein",
                cur: summary.consumed.protein_g,
                target: summary.targets.protein_target_g,
                color: Colors.herb,
              },
              {
                name: "Carbs",
                cur: summary.consumed.carbs_g,
                target: summary.targets.carbs_target_g,
                color: Colors.saffron,
              },
              {
                name: "Fat",
                cur: summary.consumed.fat_g,
                target: summary.targets.fat_target_g,
                color: "#7A6A5C",
              },
            ].map((m) => {
              const pct = m.target > 0 ? Math.min(100, (m.cur / m.target) * 100) : 0;
              return (
                <View key={m.name} style={styles.macroCol}>
                  <Text style={styles.macroName}>{m.name}</Text>
                  <Text style={styles.macroStat}>
                    {Math.round(m.cur)}
                    <Text style={styles.macroTarget}> / {Math.round(m.target)}g</Text>
                  </Text>
                  <View style={styles.smallTrack}>
                    <View style={[styles.smallFill, { width: `${pct}%`, backgroundColor: m.color }]} />
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* 1-Tap Quick Add */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Quick Add</Text>
          <Pressable style={styles.customBtn} onPress={() => setCustomOpen(true)}>
            <Ionicons name="add" size={16} color={Colors.terracotta} />
            <Text style={styles.customBtnText}>Custom Food</Text>
          </Pressable>
        </View>

        <View style={styles.presetGrid}>
          {QUICK_PRESETS.map((p) => (
            <Pressable
              key={p.label}
              style={({ pressed }) => [styles.presetCard, pressed && { opacity: 0.85 }]}
              onPress={() => handlePreset(p)}
            >
              <Text style={styles.presetTitle}>{p.label}</Text>
              <Text style={styles.presetSub}>{p.sub}</Text>
            </Pressable>
          ))}
        </View>

        {/* Logged Meals Today */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Logged Today ({summary.meals.length})</Text>
          {summary.meals.length === 0 ? (
            <Text style={styles.emptyText}>No meals logged yet today.</Text>
          ) : (
            summary.meals.map((m) => (
              <View key={m.id} style={styles.mealRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.mealTitle}>{m.label}</Text>
                  <Text style={styles.mealMeta}>
                    {m.meal_slot.charAt(0).toUpperCase() + m.meal_slot.slice(1)} · {m.servings} srv
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end", marginRight: 12 }}>
                  <Text style={styles.mealKcal}>{Math.round(m.snapshot_macros.kcal)} kcal</Text>
                  <Text style={styles.mealProt}>{Math.round(m.snapshot_macros.protein_g)}g protein</Text>
                </View>
                <Pressable onPress={() => handleDelete(m.id)} hitSlop={10}>
                  <Ionicons name="trash-outline" size={18} color={Colors.inkMuted} />
                </Pressable>
              </View>
            ))
          )}
        </View>

        {/* 7-Day Consistency */}
        <View style={styles.card}>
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
                          backgroundColor: isToday ? Colors.herb : Colors.terracotta,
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
      <Modal visible={customOpen} transparent animationType="slide" onRequestClose={() => setCustomOpen(false)}>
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

            <View style={styles.numGrid}>
              <View style={styles.numField}>
                <Text style={styles.fieldLabel}>Calories</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={qKcal} onChangeText={setQKcal} />
              </View>
              <View style={styles.numField}>
                <Text style={styles.fieldLabel}>Protein (g)</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={qProtein} onChangeText={setQProtein} />
              </View>
              <View style={styles.numField}>
                <Text style={styles.fieldLabel}>Carbs (g)</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={qCarbs} onChangeText={setQCarbs} />
              </View>
              <View style={styles.numField}>
                <Text style={styles.fieldLabel}>Fat (g)</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={qFat} onChangeText={setQFat} />
              </View>
            </View>

            <Pressable style={styles.primaryBtn} onPress={handleQuickAdd}>
              <Text style={styles.primaryBtnText}>Save to Today</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.parchment },
  content: { padding: 16, gap: 16, paddingBottom: 36 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.herbSoft,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  toastText: { fontSize: 13, fontWeight: "700", color: Colors.herb },
  heroCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 20,
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    ...CardShadow,
  },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  heroLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8, color: Colors.inkMuted },
  heroNumber: { fontFamily: Fonts.serif, fontSize: 34, fontWeight: "700", color: Colors.ink, marginTop: 2 },
  heroUnit: { fontSize: 16, fontWeight: "500", color: Colors.inkSecondary },
  eatenBadge: {
    backgroundColor: Colors.subtle,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    alignItems: "flex-end",
  },
  eatenVal: { fontFamily: Fonts.mono, fontSize: 15, fontWeight: "700", color: Colors.ink },
  eatenLbl: { fontSize: 11, fontWeight: "600", color: Colors.inkMuted },
  bigTrack: { height: 12, borderRadius: 999, backgroundColor: Colors.subtle, overflow: "hidden" },
  bigFill: { height: "100%", borderRadius: 999 },
  macroGrid: { flexDirection: "row", gap: 12, marginTop: 4 },
  macroCol: { flex: 1, gap: 4 },
  macroName: { fontSize: 12, fontWeight: "600", color: Colors.inkSecondary },
  macroStat: { fontFamily: Fonts.mono, fontSize: 14, fontWeight: "700", color: Colors.ink },
  macroTarget: { fontSize: 11, fontWeight: "500", color: Colors.inkMuted },
  smallTrack: { height: 7, borderRadius: 999, backgroundColor: Colors.subtle, overflow: "hidden" },
  smallFill: { height: "100%", borderRadius: 999 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionTitle: { fontFamily: Fonts.serif, fontSize: 19, fontWeight: "700", color: Colors.ink },
  customBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  customBtnText: { fontSize: 14, fontWeight: "700", color: Colors.terracotta },
  presetGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  presetCard: {
    width: "48%",
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    gap: 3,
    ...CardShadow,
  },
  presetTitle: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  presetSub: { fontFamily: Fonts.mono, fontSize: 11, color: Colors.inkMuted },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    ...CardShadow,
  },
  emptyText: { fontSize: 14, color: Colors.inkSecondary },
  mealRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSoft,
  },
  mealTitle: { fontSize: 15, fontWeight: "700", color: Colors.ink },
  mealMeta: { fontSize: 12, color: Colors.inkMuted, marginTop: 2 },
  mealKcal: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "700", color: Colors.ink },
  mealProt: { fontSize: 12, fontWeight: "600", color: Colors.herb },
  trendRow: { flexDirection: "row", justifyContent: "space-between", height: 126, alignItems: "flex-end" },
  trendCol: { flex: 1, alignItems: "center", gap: 4 },
  trendNum: { fontFamily: Fonts.mono, fontSize: 10, color: Colors.inkMuted },
  trendTrack: {
    width: 24,
    height: 82,
    backgroundColor: Colors.subtle,
    borderRadius: 7,
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  trendBar: { width: "100%", borderRadius: 7 },
  trendDay: { fontFamily: Fonts.mono, fontSize: 11, color: Colors.inkMuted },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(26, 22, 20, 0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
    gap: 10,
  },
  sheetTitle: { fontFamily: Fonts.serif, fontSize: 20, fontWeight: "700", color: Colors.ink },
  fieldLabel: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary, marginTop: 4 },
  input: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 15,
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
  slotPillActive: { backgroundColor: Colors.ink },
  slotText: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  numGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  numField: { width: "47%" },
  primaryBtn: {
    marginTop: 8,
    backgroundColor: Colors.terracotta,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
  },
  primaryBtnText: { color: Colors.white, fontWeight: "700", fontSize: 15 },
});
