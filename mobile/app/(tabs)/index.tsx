import { useCallback, useMemo, useRef, useState } from "react";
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
import { resolveDishPhoto } from "@/lib/dishPhotos";
import type { DailySummary, DishSummary } from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "to_try", label: "To Try" },
  { value: "testing", label: "Testing" },
  { value: "perfected", label: "Perfected" },
];

function statusMeta(status: DishSummary["status"]) {
  if (status === "perfected") {
    return { label: "Perfected", bg: Colors.primary, text: Colors.white };
  }
  if (status === "testing") {
    return { label: "Testing", bg: Colors.peachSoft, text: Colors.peachInk };
  }
  return { label: "To Try", bg: "rgba(255,255,255,0.94)", text: Colors.ink };
}

export default function KitchenLibraryScreen() {
  const router = useRouter();
  const initialDishes = getCachedDishesSync();
  const [dishes, setDishes] = useState<DishSummary[]>(initialDishes || []);
  const [daily, setDaily] = useState<DailySummary | null>(getCachedDailySummarySync());
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [fitsRemaining, setFitsRemaining] = useState(false);
  const [loading, setLoading] = useState(initialDishes === null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const hasHydratedRef = useRef(initialDishes !== null);

  const load = useCallback(
    async (isRefresh = false) => {
      const tok = await getAuthToken();
      if (!tok) {
        setLoading(false);
        setRefreshing(false);
        router.replace("/auth");
        return;
      }

      // Hydrate from AsyncStorage on cold app start before network returns
      if (!hasHydratedRef.current && !statusFilter && !fitsRemaining) {
        const [diskDishes, diskDaily] = await Promise.all([
          hydrateCachedDishes(),
          hydrateCachedDailySummary(),
        ]);
        if (diskDishes) {
          setDishes(diskDishes);
          hasHydratedRef.current = true;
          setLoading(false);
        }
        if (diskDaily) setDaily(diskDaily);
      }

      if (isRefresh) {
        setRefreshing(true);
      } else if (!hasHydratedRef.current) {
        setLoading(true);
      }
      setError("");
      try {
        const [dishRes, dailyRes] = await Promise.all([
          api.listDishes({ status: statusFilter || undefined, fitsRemaining }),
          api.getDailySummary(),
        ]);
        setDishes(dishRes.dishes || []);
        setDaily(dailyRes);
        hasHydratedRef.current = true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not load recipes.";
        if (msg.toLowerCase().includes("authorization")) {
          router.replace("/auth");
          return;
        }
        if (!hasHydratedRef.current) setError(msg);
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

  const isTrulyEmpty =
    !loading && dishes.length === 0 && !statusFilter && !fitsRemaining && !search;

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      {/* Stitch Top Brand Bar */}
      <View style={styles.topBar}>
        <View style={styles.topTitleRow}>
          <Image
            source={require("@/assets/images/icon.png")}
            style={styles.miniLogo}
            resizeMode="cover"
          />
          <Text style={styles.pageTitle}>Recipes</Text>
        </View>
      </View>

      {/* Search + Stitch Filter Chips (hidden on Day-1 empty book) */}
      {!isTrulyEmpty ? (
        <View style={styles.headerArea}>
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={17} color={Colors.inkMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search recipes or ingredients..."
              placeholderTextColor={Colors.inkMuted}
              value={search}
              onChangeText={setSearch}
            />
            {search ? (
              <Pressable onPress={() => setSearch("")} hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={Colors.inkMuted} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            <Pressable
              style={[
                styles.fitsChip,
                fitsRemaining && styles.fitsChipActive,
              ]}
              onPress={() => setFitsRemaining((v) => !v)}
            >
              <Ionicons
                name={fitsRemaining ? "checkmark-circle" : "sparkles-outline"}
                size={13}
                color={fitsRemaining ? Colors.white : Colors.peachInk}
              />
              <Text style={[styles.fitsChipText, fitsRemaining && styles.pillTextActive]}>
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
          <ActivityIndicator size="large" color={Colors.primary} />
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
              tintColor={Colors.primary}
            />
          }
          ListEmptyComponent={
            isTrulyEmpty ? (
              <View style={styles.onboardCard}>
                <View style={styles.onboardIconWrap}>
                  <Ionicons name="book-outline" size={28} color={Colors.primary} />
                </View>
                <Text style={styles.onboardTitle}>Start Your Recipe Book</Text>
                <Text style={styles.onboardSub}>Add your first dish in seconds</Text>

                <View style={styles.onboardActions}>
                  <Pressable
                    style={styles.onboardRow}
                    onPress={() => router.push("/import-modal?mode=photo")}
                  >
                    <View style={[styles.rowIcon, { backgroundColor: Colors.primarySoft }]}>
                      <Ionicons name="scan-outline" size={20} color={Colors.primary} />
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
                    <View style={[styles.rowIcon, { backgroundColor: Colors.peachSoft }]}>
                      <Ionicons name="mic-outline" size={20} color={Colors.peachInk} />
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
                    <View style={[styles.rowIcon, { backgroundColor: Colors.subtle }]}>
                      <Ionicons name="create-outline" size={20} color={Colors.ink} />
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
                <Ionicons name="search-outline" size={30} color={Colors.inkMuted} />
                <Text style={styles.emptyTitle}>
                  {fitsRemaining ? "Nothing fits remaining calories" : "No matching recipes"}
                </Text>
                <Text style={styles.emptySub}>Try clearing a filter or adding a new recipe.</Text>
              </View>
            )
          }
          renderItem={({ item }) => {
            const photoSource = resolveDishPhoto(item.photo_uri);
            const badge = statusMeta(item.status);
            return (
              <Pressable
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                onPress={() => router.push(`/dish/${item.id}`)}
              >
                {/* Stitch Full-Bleed Photo + Top-Right Status Pill */}
                <View style={styles.coverWrap}>
                  {photoSource ? (
                    <Image source={photoSource} style={styles.coverImg} resizeMode="cover" />
                  ) : (
                    <View style={styles.coverFallback}>
                      <Ionicons name="restaurant-outline" size={32} color={Colors.primary} />
                    </View>
                  )}

                  <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.statusBadgeText, { color: badge.text }]}>
                      {badge.label}
                    </Text>
                  </View>
                </View>

                {/* Stitch Compact Clean Card Footer */}
                <View style={styles.cardBody}>
                  <View style={styles.titleRow}>
                    <Text style={styles.dishTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <View style={styles.versionBadge}>
                      <Text style={styles.versionText}>
                        {item.head_version_label || "v1.0"}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.macroLine}>
                    <Text style={styles.macroKcal}>
                      {Math.round(item.per_serving_macros.kcal)} kcal
                    </Text>
                    {"  "}
                    {Math.round(item.per_serving_macros.protein_g)}g P ·{" "}
                    {Math.round(item.per_serving_macros.carbs_g)}g C ·{" "}
                    {Math.round(item.per_serving_macros.fat_g)}g F
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      {/* Stitch Circular Forest-Green Floating + Button */}
      <Pressable
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
        onPress={() => router.push("/import-modal")}
        accessibilityLabel="Add Recipe"
      >
        <Ionicons name="add" size={28} color={Colors.white} />
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  topBar: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  topTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  miniLogo: {
    width: 28,
    height: 28,
    borderRadius: 8,
  },
  pageTitle: {
    fontFamily: Fonts.sans,
    fontSize: 22,
    fontWeight: "800",
    color: Colors.ink,
    letterSpacing: -0.4,
  },
  headerArea: {
    paddingHorizontal: 18,
    paddingBottom: 10,
    gap: 10,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.subtle,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: Colors.ink,
    padding: 0,
  },
  filterRow: {
    gap: 7,
    paddingVertical: 2,
  },
  fitsChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.peachSoft,
  },
  fitsChipActive: {
    backgroundColor: Colors.peachInk,
  },
  fitsChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.peachInk,
  },
  filterPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  pillActive: {
    backgroundColor: Colors.ink,
    borderColor: Colors.ink,
  },
  pillText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  pillTextActive: {
    color: Colors.white,
  },
  listContent: {
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 96,
    gap: 16,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    ...CardShadow,
  },
  cardPressed: {
    opacity: 0.96,
    transform: [{ scale: 0.99 }],
  },
  coverWrap: {
    width: "100%",
    height: 172,
    backgroundColor: Colors.primarySoft,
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
    backgroundColor: Colors.primarySoft,
  },
  statusBadge: {
    position: "absolute",
    top: 12,
    right: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  cardBody: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 5,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  dishTitle: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: "700",
    color: Colors.ink,
  },
  versionBadge: {
    backgroundColor: Colors.subtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  versionText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  macroLine: {
    fontSize: 12.5,
    color: Colors.inkSecondary,
    fontWeight: "500",
  },
  macroKcal: {
    color: Colors.ink,
    fontWeight: "700",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  errorBanner: {
    marginHorizontal: 18,
    marginBottom: 8,
    backgroundColor: Colors.crimsonSoft,
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    color: Colors.crimson,
    fontSize: 13,
    fontWeight: "600",
  },
  onboardCard: {
    marginTop: 18,
    backgroundColor: Colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 20,
    alignItems: "center",
    gap: 8,
    ...CardShadow,
  },
  onboardIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  onboardTitle: {
    fontFamily: Fonts.sans,
    fontSize: 20,
    fontWeight: "800",
    color: Colors.ink,
  },
  onboardSub: {
    fontSize: 13,
    color: Colors.inkSecondary,
    marginBottom: 8,
  },
  onboardActions: {
    width: "100%",
    gap: 10,
  },
  onboardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.bg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 13,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 11,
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
    marginTop: 2,
  },
  emptyCard: {
    marginTop: 40,
    backgroundColor: Colors.surface,
    borderRadius: 18,
    padding: 28,
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  emptyTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: "700",
    color: Colors.ink,
  },
  emptySub: {
    fontSize: 13,
    color: Colors.inkSecondary,
    textAlign: "center",
  },
  fab: {
    position: "absolute",
    right: 18,
    bottom: 18,
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 5,
  },
  fabPressed: {
    transform: [{ scale: 0.95 }],
  },
});
