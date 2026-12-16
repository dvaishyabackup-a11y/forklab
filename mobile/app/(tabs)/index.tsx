import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/lib/api";
import type { DailySummary, DishSummary } from "@/lib/types";
import { Colors, Fonts } from "@/constants/theme";

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "to_try", label: "To Try" },
  { value: "testing", label: "In R&D" },
  { value: "perfected", label: "Perfected" },
];

export default function KitchenLibraryScreen() {
  const router = useRouter();
  const [dishes, setDishes] = useState<DishSummary[]>([]);
  const [daily, setDaily] = useState<DailySummary | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [fitsRemaining, setFitsRemaining] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [dishRes, dailyRes] = await Promise.all([
          api.listDishes({ status: statusFilter || undefined, fitsRemaining }),
          api.getDailySummary(),
        ]);
        setDishes(dishRes.dishes || []);
        setDaily(dailyRes);
      } catch (err) {
        setError(
          err instanceof Error
            ? `${err.message} — Check your Go server URL in the Settings tab.`
            : "Failed to connect to ForkLab API"
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, fitsRemaining]
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  return (
    <View style={styles.screen}>
      {/* Action Header + Filters */}
      <View style={styles.topSection}>
        <View style={styles.actionRow}>
          <Text style={styles.subtitle}>Git-versioned recipes, macros &amp; ₹ cost</Text>
          <Pressable
            style={styles.primaryBtn}
            onPress={() => router.push("/import-modal")}
          >
            <Ionicons name="add" size={18} color={Colors.white} />
            <Text style={styles.primaryBtnText}>Import Reel</Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.value;
            return (
              <Pressable
                key={f.value || "all"}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setStatusFilter(f.value)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            style={[styles.chip, fitsRemaining && styles.chipHerbActive]}
            onPress={() => setFitsRemaining((v) => !v)}
          >
            <Text
              style={[
                styles.chipText,
                fitsRemaining && styles.chipTextActive,
              ]}
            >
              {fitsRemaining ? "✓ " : ""}Fits Today
              {daily ? ` (${Math.round(daily.remaining.kcal)} kcal)` : ""}
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            style={styles.secondaryBtn}
            onPress={() => router.push("/(tabs)/settings")}
          >
            <Text style={styles.secondaryBtnText}>Open Server Settings</Text>
          </Pressable>
        </View>
      ) : null}

      {loading && !refreshing ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.terracotta} />
        </View>
      ) : (
        <FlatList
          data={dishes}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load(true)}
              tintColor={Colors.terracotta}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>
                {fitsRemaining
                  ? "No recipes fit remaining calories today"
                  : "Your recipe lab is empty"}
              </Text>
              <Text style={styles.emptySub}>
                Import an Instagram Reel or create a dish from scratch to start branching.
              </Text>
              <Pressable
                style={[styles.primaryBtn, { marginTop: 14 }]}
                onPress={() => router.push("/import-modal")}
              >
                <Text style={styles.primaryBtnText}>+ Import Reel / New Dish</Text>
              </Pressable>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
              onPress={() => router.push(`/dish/${item.id}`)}
            >
              <View style={styles.cardHeader}>
                <View
                  style={[
                    styles.statusBadge,
                    item.status === "perfected"
                      ? styles.badgePerfected
                      : item.status === "testing"
                      ? styles.badgeTesting
                      : styles.badgeToTry,
                  ]}
                >
                  <Text style={styles.statusText}>
                    {item.status.replace("_", " ").toUpperCase()}
                  </Text>
                </View>

                <View style={styles.rightBadges}>
                  {item.avg_rating != null ? (
                    <Text style={styles.ratingText}>★ {item.avg_rating.toFixed(1)}</Text>
                  ) : null}
                  <View style={styles.versionBadge}>
                    <Text style={styles.versionText}>
                      {item.head_version_label || "v1.0"}
                    </Text>
                  </View>
                </View>
              </View>

              <Text style={styles.dishTitle}>{item.title}</Text>
              {item.description ? (
                <Text style={styles.dishDesc} numberOfLines={2}>
                  {item.description}
                </Text>
              ) : null}

              <View style={styles.metricsRow}>
                <View style={styles.metricCol}>
                  <Text style={styles.metricLabel}>CALORIES</Text>
                  <Text style={styles.metricValue}>
                    {Math.round(item.per_serving_macros.kcal)} kcal
                  </Text>
                </View>
                <View style={styles.metricCol}>
                  <Text style={styles.metricLabel}>PROTEIN</Text>
                  <Text style={[styles.metricValue, { color: Colors.herb }]}>
                    {item.per_serving_macros.protein_g.toFixed(1)}g
                  </Text>
                </View>
                <View style={styles.metricCol}>
                  <Text style={styles.metricLabel}>COST / PLATE</Text>
                  <Text style={[styles.metricValue, { color: Colors.terracotta }]}>
                    ₹{item.cost_per_serving_inr.toFixed(0)}
                  </Text>
                </View>
              </View>

              <View style={styles.cardFooter}>
                <Text style={styles.footerMeta}>
                  {item.branch_count} {item.branch_count === 1 ? "branch" : "branches"}
                </Text>
                <Text style={styles.footerLink}>Open R&amp;D Lab →</Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.parchment,
  },
  topSection: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSoft,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  subtitle: {
    fontSize: 13,
    color: Colors.inkSecondary,
    flex: 1,
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.terracotta,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  primaryBtnText: {
    color: Colors.white,
    fontWeight: "700",
    fontSize: 13,
  },
  secondaryBtn: {
    marginTop: 8,
    alignSelf: "flex-start",
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  secondaryBtnText: {
    color: Colors.ink,
    fontWeight: "600",
    fontSize: 13,
  },
  chipRow: {
    gap: 8,
    paddingBottom: 4,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  chipActive: {
    backgroundColor: Colors.ink,
    borderColor: Colors.ink,
  },
  chipHerbActive: {
    backgroundColor: Colors.herb,
    borderColor: Colors.herb,
  },
  chipText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  chipTextActive: {
    color: Colors.white,
  },
  listContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 16,
    gap: 8,
  },
  cardPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.99 }],
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeToTry: { backgroundColor: Colors.subtle },
  badgeTesting: { backgroundColor: Colors.saffronSoft },
  badgePerfected: { backgroundColor: Colors.herbSoft },
  statusText: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: Colors.inkSecondary,
  },
  rightBadges: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  ratingText: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: "700",
    color: Colors.saffron,
  },
  versionBadge: {
    backgroundColor: Colors.subtle,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  versionText: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: "600",
    color: Colors.ink,
  },
  dishTitle: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: "700",
    color: Colors.ink,
  },
  dishDesc: {
    fontSize: 13,
    color: Colors.inkSecondary,
    lineHeight: 19,
  },
  metricsRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: Colors.borderSoft,
    paddingTop: 10,
    marginTop: 4,
  },
  metricCol: {
    flex: 1,
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: Colors.inkMuted,
  },
  metricValue: {
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: "700",
    color: Colors.ink,
    marginTop: 2,
  },
  cardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
  },
  footerMeta: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    color: Colors.inkMuted,
  },
  footerLink: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.terracotta,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBox: {
    margin: 16,
    padding: 14,
    borderRadius: 12,
    backgroundColor: Colors.crimsonSoft,
  },
  errorText: {
    color: Colors.crimson,
    fontSize: 13,
    fontWeight: "500",
  },
  emptyCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    padding: 28,
    alignItems: "center",
  },
  emptyTitle: {
    fontFamily: Fonts.serif,
    fontSize: 18,
    fontWeight: "700",
    color: Colors.ink,
    textAlign: "center",
  },
  emptySub: {
    fontSize: 13,
    color: Colors.inkSecondary,
    textAlign: "center",
    marginTop: 6,
  },
});
