import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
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
import { resolveDishPhoto } from "@/lib/dishPhotos";
import type { DailySummary, DishSummary } from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "to_try", label: "To Try" },
  { value: "testing", label: "Testing" },
  { value: "perfected", label: "Perfected" },
];

export default function KitchenLibraryScreen() {
  const router = useRouter();
  const [dishes, setDishes] = useState<DishSummary[]>([]);
  const [daily, setDaily] = useState<DailySummary | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [fitsRemaining, setFitsRemaining] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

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
      setError("");
      try {
        const [dishRes, dailyRes] = await Promise.all([
          api.listDishes({ status: statusFilter || undefined, fitsRemaining }),
          api.getDailySummary(),
        ]);
        setDishes(dishRes.dishes || []);
        setDaily(dailyRes);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not load recipes.";
        if (msg.toLowerCase().includes("authorization")) {
          router.replace("/auth");
          return;
        }
        setError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, fitsRemaining, router]
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const visibleDishes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return dishes;
    return dishes.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q)
    );
  }, [dishes, search]);

  const isTrulyEmpty = !loading && dishes.length === 0 && !statusFilter && !fitsRemaining && !search;

  return (
    <View style={styles.screen}>
      {/* Search + Clean Filter Pills (hidden on empty Day-1 kitchen for cleaner onboarding) */}
      {!isTrulyEmpty ? (
        <View style={styles.headerArea}>
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={18} color={Colors.inkMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search recipes..."
              placeholderTextColor={Colors.inkMuted}
              value={search}
              onChangeText={setSearch}
            />
            {search ? (
              <Pressable onPress={() => setSearch("")} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={Colors.inkMuted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            <Pressable
              style={[styles.filterPill, fitsRemaining && styles.pillHerbActive]}
              onPress={() => setFitsRemaining((v) => !v)}
            >
              <Ionicons
                name={fitsRemaining ? "checkmark-circle" : "flame-outline"}
                size={14}
                color={fitsRemaining ? Colors.white : Colors.herb}
              />
              <Text style={[styles.pillText, fitsRemaining && styles.pillTextActive]}>
                Fits Today{daily ? ` · ${Math.round(daily.remaining.kcal)} kcal` : ""}
              </Text>
            </Pressable>

            {STATUS_FILTERS.map((f) => {
              const active = statusFilter === f.value;
              return (
                <Pressable
                  key={f.value || "all"}
                  style={[styles.filterPill, active && styles.pillActive]}
                  onPress={() => setStatusFilter(f.value)}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {loading && !refreshing ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.terracotta} />
        </View>
      ) : (
        <FlatList
          data={visibleDishes}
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
            isTrulyEmpty ? (
              <View style={styles.onboardCard}>
                <View style={styles.onboardIconWrap}>
                  <Ionicons name="restaurant-outline" size={30} color={Colors.terracotta} />
                </View>
                <Text style={styles.onboardTitle}>Start Your Recipe Book</Text>
                <Text style={styles.onboardSub}>Add your first dish in seconds</Text>

                <View style={styles.onboardActions}>
                  <Pressable
                    style={styles.onboardRow}
                    onPress={() => router.push("/import-modal?mode=photo")}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: Colors.herbSoft }]}>
                      <Ionicons name="camera-outline" size={20} color={Colors.herb} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>Scan Photo or Screenshot</Text>
                      <Text style={styles.rowSub}>Instagram recipe or cookbook page</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.inkMuted} />
                  </Pressable>

                  <Pressable
                    style={styles.onboardRow}
                    onPress={() => router.push("/import-modal?mode=voice")}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: Colors.saffronSoft }]}>
                      <Ionicons name="mic-outline" size={20} color={Colors.saffron} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>Speak a Recipe</Text>
                      <Text style={styles.rowSub}>English or Hinglish voice note</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.inkMuted} />
                  </Pressable>

                  <Pressable
                    style={styles.onboardRow}
                    onPress={() => router.push("/import-modal?mode=manual")}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: Colors.terracottaSoft }]}>
                      <Ionicons name="create-outline" size={20} color={Colors.terracotta} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>Write From Scratch</Text>
                      <Text style={styles.rowSub}>Pick ingredients &amp; see live macros</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.inkMuted} />
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.emptyCard}>
                <Ionicons name="search-outline" size={32} color={Colors.inkMuted} />
                <Text style={styles.emptyTitle}>
                  {fitsRemaining ? "Nothing fits remaining calories" : "No matching recipes"}
                </Text>
                <Text style={styles.emptySub}>Try clearing a filter or adding a new recipe.</Text>
              </View>
            )
          }
          renderItem={({ item }) => {
            const photoSource = resolveDishPhoto(item.photo_uri);
            return (
              <Pressable
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                onPress={() => router.push(`/dish/${item.id}`)}
              >
                {/* Full-Bleed Dish Cover Photo */}
                <View style={styles.coverWrap}>
                  {photoSource ? (
                    <Image source={photoSource} style={styles.coverImg} resizeMode="cover" />
                  ) : (
                    <View style={styles.coverFallback}>
                      <Ionicons name="restaurant-outline" size={34} color={Colors.terracotta} />
                    </View>
                  )}

                  {item.avg_rating != null ? (
                    <View style={styles.ratingBadge}>
                      <Ionicons name="star" size={12} color={Colors.saffron} />
                      <Text style={styles.ratingText}>{item.avg_rating.toFixed(1)}</Text>
                    </View>
                  ) : null}

                  {item.branch_count > 1 ? (
                    <View style={styles.varBadge}>
                      <Text style={styles.varBadgeText}>{item.branch_count} versions</Text>
                    </View>
                  ) : null}
                </View>

                {/* Clean Card Footer */}
                <View style={styles.cardBody}>
                  <Text style={styles.dishTitle} numberOfLines={2}>
                    {item.title}
                  </Text>

                  <View style={styles.statStrip}>
                    <View style={styles.statPill}>
                      <Text style={styles.statValue}>
                        {Math.round(item.per_serving_macros.kcal)}
                      </Text>
                      <Text style={styles.statUnit}>kcal</Text>
                    </View>

                    <View style={[styles.statPill, { backgroundColor: Colors.herbSoft }]}>
                      <Text style={[styles.statValue, { color: Colors.herb }]}>
                        {Math.round(item.per_serving_macros.protein_g)}g
                      </Text>
                      <Text style={[styles.statUnit, { color: Colors.herb }]}>protein</Text>
                    </View>

                    <Text style={styles.macroTail}>
                      {Math.round(item.per_serving_macros.carbs_g)}C ·{" "}
                      {Math.round(item.per_serving_macros.fat_g)}F
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {/* Floating Add Recipe Button */}
      <Pressable
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
        onPress={() => router.push("/import-modal")}
      >
        <Ionicons name="add" size={22} color={Colors.white} />
        <Text style={styles.fabText}>Add Recipe</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.parchment,
  },
  headerArea: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 10,
    gap: 10,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.ink,
    padding: 0,
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  pillActive: {
    backgroundColor: Colors.ink,
    borderColor: Colors.ink,
  },
  pillHerbActive: {
    backgroundColor: Colors.herb,
    borderColor: Colors.herb,
  },
  pillText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  pillTextActive: {
    color: Colors.white,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 98,
    gap: 18,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    ...CardShadow,
  },
  cardPressed: {
    opacity: 0.95,
    transform: [{ scale: 0.99 }],
  },
  coverWrap: {
    width: "100%",
    height: 182,
    backgroundColor: Colors.terracottaSoft,
    position: "relative",
  },
  coverImg: {
    width: "100%",
    height: "100%",
  },
  coverFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F6ECE4",
  },
  ratingBadge: {
    position: "absolute",
    top: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  ratingText: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: "700",
    color: Colors.ink,
  },
  varBadge: {
    position: "absolute",
    bottom: 12,
    left: 12,
    backgroundColor: "rgba(26, 22, 20, 0.72)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  varBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.white,
  },
  cardBody: {
    padding: 16,
    gap: 10,
  },
  dishTitle: {
    fontFamily: Fonts.serif,
    fontSize: 21,
    fontWeight: "700",
    color: Colors.ink,
    lineHeight: 26,
  },
  statStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statPill: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
    backgroundColor: Colors.subtle,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  statValue: {
    fontFamily: Fonts.mono,
    fontSize: 13,
    fontWeight: "700",
    color: Colors.ink,
  },
  statUnit: {
    fontSize: 11,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  macroTail: {
    marginLeft: "auto",
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: "600",
    color: Colors.inkMuted,
  },
  fab: {
    position: "absolute",
    right: 18,
    bottom: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.terracotta,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 999,
    ...CardShadow,
  },
  fabPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.97 }],
  },
  fabText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: "700",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 14,
    borderRadius: 14,
    backgroundColor: Colors.crimsonSoft,
    gap: 6,
  },
  errorText: {
    color: Colors.crimson,
    fontSize: 13,
    fontWeight: "600",
  },
  onboardCard: {
    marginTop: 12,
    padding: 22,
    borderRadius: 22,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    alignItems: "center",
    gap: 8,
    ...CardShadow,
  },
  onboardIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.terracottaSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  onboardTitle: {
    fontFamily: Fonts.serif,
    fontSize: 22,
    fontWeight: "700",
    color: Colors.ink,
  },
  onboardSub: {
    fontSize: 14,
    color: Colors.inkSecondary,
    marginBottom: 10,
  },
  onboardActions: {
    width: "100%",
    gap: 10,
  },
  onboardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 14,
    padding: 13,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.ink,
  },
  rowSub: {
    fontSize: 12,
    color: Colors.inkSecondary,
    marginTop: 1,
  },
  emptyCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    padding: 36,
    alignItems: "center",
    gap: 8,
    marginTop: 12,
  },
  emptyTitle: {
    fontFamily: Fonts.serif,
    fontSize: 18,
    fontWeight: "700",
    color: Colors.ink,
    textAlign: "center",
  },
  emptySub: {
    fontSize: 14,
    color: Colors.inkSecondary,
    textAlign: "center",
  },
});
