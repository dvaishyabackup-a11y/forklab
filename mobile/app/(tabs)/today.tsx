import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { api } from "@/lib/api";
import type { DailySummary } from "@/lib/types";
import { Colors, Fonts } from "@/constants/theme";

const QUICK_PRESETS = [
  { label: "2 Boiled Eggs", slot: "breakfast", kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5, cost: 15 },
  { label: "1 Scoop Whey", slot: "snack", kcal: 111, protein_g: 24.6, carbs_g: 1.2, fat_g: 0.6, cost: 84 },
  { label: "1 Katori Dahi", slot: "lunch", kcal: 92, protein_g: 5.3, carbs_g: 7.1, fat_g: 5.0, cost: 14 },
  { label: "Eating Out", slot: "dinner", kcal: 650, protein_g: 24, carbs_g: 68, fat_g: 28, cost: 280 },
];

export default function TodayMacrosScreen() {
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Quick add form
  const [qLabel, setQLabel] = useState("");
  const [qKcal, setQKcal] = useState("200");
  const [qProtein, setQProtein] = useState("15");
  const [qCarbs, setQCarbs] = useState("20");
  const [qFat, setQFat] = useState("6");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await api.getDailySummary();
      setSummary(res);
    } catch {}
    setLoading(false);
    setRefreshing(false);
  }, []);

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
        cost_inr: p.cost,
      });
      await load(true);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to log preset");
    }
  }

  async function handleQuickAdd() {
    if (!qLabel.trim()) return;
    try {
      await api.logMeal({
        meal_slot: "snack",
        servings: 1,
        label: qLabel.trim(),
        macros: {
          kcal: Number(qKcal) || 0,
          protein_g: Number(qProtein) || 0,
          carbs_g: Number(qCarbs) || 0,
          fat_g: Number(qFat) || 0,
          fiber_g: 0,
        },
      });
      setQLabel("");
      await load(true);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to add entry");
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
        <Text style={{ color: Colors.inkSecondary }}>
          Unable to load macros — verify your Go server URL in Settings.
        </Text>
      </View>
    );
  }

  const maxTrend = Math.max(
    summary.targets.daily_kcal_target,
    ...summary.trend_7d.map((t) => t.kcal)
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => load(true)}
          tintColor={Colors.terracotta}
        />
      }
    >
      {/* Daily Allowance Bars */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Daily Allowance ({summary.date})</Text>
          <Text style={styles.spendText}>₹{Math.round(summary.total_cost_inr)}</Text>
        </View>

        {[
          {
            name: "Calories",
            cur: summary.consumed.kcal,
            target: summary.targets.daily_kcal_target,
            rem: summary.remaining.kcal,
            unit: " kcal",
            color: Colors.terracotta,
          },
          {
            name: "Protein",
            cur: summary.consumed.protein_g,
            target: summary.targets.protein_target_g,
            rem: summary.remaining.protein_g,
            unit: "g",
            color: Colors.herb,
          },
          {
            name: "Carbs",
            cur: summary.consumed.carbs_g,
            target: summary.targets.carbs_target_g,
            rem: summary.remaining.carbs_g,
            unit: "g",
            color: Colors.saffron,
          },
          {
            name: "Fat",
            cur: summary.consumed.fat_g,
            target: summary.targets.fat_target_g,
            rem: summary.remaining.fat_g,
            unit: "g",
            color: "#6B5B4D",
          },
        ].map((bar) => {
          const pct = bar.target > 0 ? Math.min(100, (bar.cur / bar.target) * 100) : 0;
          return (
            <View key={bar.name} style={{ gap: 5 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.barLabel}>{bar.name}</Text>
                <Text style={styles.barValue}>
                  {Math.round(bar.cur)} / {Math.round(bar.target)}
                  {bar.unit} ({Math.round(bar.rem)} left)
                </Text>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${pct}%`, backgroundColor: bar.color }]} />
              </View>
            </View>
          );
        })}
      </View>

      {/* Quick-Add Presets & Custom */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Quick-Add</Text>
        <View style={styles.chipWrap}>
          {QUICK_PRESETS.map((p) => (
            <Pressable key={p.label} style={styles.chip} onPress={() => handlePreset(p)}>
              <Text style={styles.chipText}>+ {p.label}</Text>
            </Pressable>
          ))}
        </View>

        <TextInput
          style={styles.input}
          placeholder="Custom meal (e.g. Cafe Masala Dosa)"
          placeholderTextColor={Colors.inkMuted}
          value={qLabel}
          onChangeText={setQLabel}
        />
        <View style={{ flexDirection: "row", gap: 6 }}>
          <TextInput style={styles.numInput} keyboardType="numeric" value={qKcal} onChangeText={setQKcal} placeholder="Kcal" />
          <TextInput style={styles.numInput} keyboardType="numeric" value={qProtein} onChangeText={setQProtein} placeholder="P" />
          <TextInput style={styles.numInput} keyboardType="numeric" value={qCarbs} onChangeText={setQCarbs} placeholder="C" />
          <TextInput style={styles.numInput} keyboardType="numeric" value={qFat} onChangeText={setQFat} placeholder="F" />
          <Pressable style={styles.addBtn} onPress={handleQuickAdd}>
            <Text style={{ color: Colors.white, fontWeight: "700", fontSize: 13 }}>Add</Text>
          </Pressable>
        </View>
      </View>

      {/* Logged Meals */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Logged Today ({summary.meals.length})</Text>
        {summary.meals.length === 0 ? (
          <Text style={{ color: Colors.inkMuted, fontSize: 13 }}>
            No meals logged yet. Tap Log Today on any recipe or use Quick-Add above.
          </Text>
        ) : (
          summary.meals.map((m) => (
            <View key={m.id} style={styles.mealRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mealTitle}>{m.label}</Text>
                <Text style={styles.mealMeta}>
                  {m.meal_slot} · {m.servings} srv
                  {m.snapshot_cost_inr > 0 ? ` · ₹${Math.round(m.snapshot_cost_inr)}` : ""}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end", marginRight: 10 }}>
                <Text style={styles.mealKcal}>{Math.round(m.snapshot_macros.kcal)} kcal</Text>
                <Text style={styles.mealProt}>{m.snapshot_macros.protein_g.toFixed(1)}g P</Text>
              </View>
              <Pressable onPress={() => handleDelete(m.id)}>
                <Text style={{ color: Colors.crimson, fontWeight: "700", fontSize: 16 }}>×</Text>
              </Pressable>
            </View>
          ))
        )}
      </View>

      {/* 7-Day Consistency */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>7-Day Consistency</Text>
        <View style={styles.trendRow}>
          {summary.trend_7d.map((pt) => {
            const pct = maxTrend > 0 ? Math.min(100, (pt.kcal / maxTrend) * 100) : 0;
            return (
              <View key={pt.date} style={styles.trendCol}>
                <Text style={styles.trendNum}>{pt.kcal > 0 ? Math.round(pt.kcal) : "—"}</Text>
                <View style={styles.trendTrack}>
                  <View
                    style={[
                      styles.trendBar,
                      {
                        height: `${pct}%`,
                        backgroundColor: pt.date === summary.date ? Colors.herb : Colors.terracotta,
                      },
                    ]}
                  />
                </View>
                <Text style={styles.trendDay}>{pt.date.slice(5)}</Text>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.parchment },
  content: { padding: 16, gap: 14, paddingBottom: 36 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 15,
    gap: 11,
  },
  cardTitle: { fontFamily: Fonts.serif, fontSize: 18, fontWeight: "700", color: Colors.ink },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  spendText: { fontFamily: Fonts.mono, fontSize: 14, fontWeight: "700", color: Colors.terracotta },
  barLabel: { fontSize: 13, fontWeight: "700", color: Colors.ink },
  barValue: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.inkSecondary },
  track: { height: 10, borderRadius: 999, backgroundColor: Colors.subtle, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 999 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  chipText: { fontSize: 12, fontWeight: "600", color: Colors.ink },
  input: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
    color: Colors.ink,
  },
  numInput: {
    flex: 1,
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 8,
    paddingVertical: 7,
    textAlign: "center",
    fontFamily: Fonts.mono,
    fontSize: 13,
    color: Colors.ink,
  },
  addBtn: {
    backgroundColor: Colors.terracotta,
    paddingHorizontal: 14,
    borderRadius: 8,
    justifyContent: "center",
  },
  mealRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSoft,
  },
  mealTitle: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  mealMeta: { fontFamily: Fonts.mono, fontSize: 11, color: Colors.inkMuted },
  mealKcal: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "700", color: Colors.ink },
  mealProt: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.herb },
  trendRow: { flexDirection: "row", justifyContent: "space-between", height: 130, alignItems: "flex-end" },
  trendCol: { flex: 1, alignItems: "center", gap: 4 },
  trendNum: { fontFamily: Fonts.mono, fontSize: 10, color: Colors.inkMuted },
  trendTrack: {
    width: 24,
    height: 85,
    backgroundColor: Colors.subtle,
    borderRadius: 6,
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  trendBar: { width: "100%", borderRadius: 6 },
  trendDay: { fontFamily: Fonts.mono, fontSize: 10, color: Colors.inkSecondary },
});
