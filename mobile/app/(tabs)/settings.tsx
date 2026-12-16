import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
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
  getCachedQuotaSync,
  getCachedUser,
  getCachedUserSync,
} from "@/lib/api";
import type { AIQuotaStatus, UserAccount } from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

function getInitials(name?: string, email?: string): string {
  const src = (name || email || "F").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export default function ProfileScreen() {
  const router = useRouter();
  const initialUser = getCachedUserSync();
  const initialDaily = getCachedDailySummarySync();
  const [user, setUser] = useState<UserAccount | null>(initialUser);
  const [aiQuota, setAiQuota] = useState<AIQuotaStatus>(
    getCachedQuotaSync() || { used: 0, limit: 200, remaining: 200 }
  );
  const [loadingProfile, setLoadingProfile] = useState(!initialUser);
  const [savedToast, setSavedToast] = useState("");

  // Daily goals
  const [kcal, setKcal] = useState(
    initialDaily?.targets ? String(initialDaily.targets.daily_kcal_target) : "2000"
  );
  const [protein, setProtein] = useState(
    initialDaily?.targets ? String(initialDaily.targets.protein_target_g) : "140"
  );
  const [carbs, setCarbs] = useState(
    initialDaily?.targets ? String(initialDaily.targets.carbs_target_g) : "220"
  );
  const [fat, setFat] = useState(
    initialDaily?.targets ? String(initialDaily.targets.fat_target_g) : "65"
  );

  const refreshAll = useCallback(async () => {
    const tok = await getAuthToken();
    if (!tok) {
      setLoadingProfile(false);
      router.replace("/auth");
      return;
    }

    const cached = await getCachedUser();
    if (cached) {
      setUser(cached);
      setLoadingProfile(false);
    }

    const [meRes, summaryRes] = await Promise.allSettled([
      api.getMe(),
      api.getDailySummary(),
    ]);

    if (meRes.status === "fulfilled") {
      setUser(meRes.value.user);
      if (meRes.value.ai_quota) {
        setAiQuota(meRes.value.ai_quota);
      }
    } else if (!cached) {
      setLoadingProfile(false);
      router.replace("/auth");
      return;
    }

    if (summaryRes.status === "fulfilled" && summaryRes.value?.targets) {
      setKcal(String(summaryRes.value.targets.daily_kcal_target));
      setProtein(String(summaryRes.value.targets.protein_target_g));
      setCarbs(String(summaryRes.value.targets.carbs_target_g));
      setFat(String(summaryRes.value.targets.fat_target_g));
    }

    setLoadingProfile(false);
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      refreshAll();
    }, [refreshAll])
  );

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setAiQuota({ used: 0, limit: 200, remaining: 200 });
    router.replace("/auth");
  }

  async function handleSaveTargets() {
    try {
      await api.updateTargets({
        daily_kcal_target: Number(kcal) || 2000,
        protein_target_g: Number(protein) || 140,
        carbs_target_g: Number(carbs) || 220,
        fat_target_g: Number(fat) || 65,
      });
      setSavedToast("Daily nutrition goals saved");
      setTimeout(() => setSavedToast(""), 2400);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to save goals");
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.pageTitle}>Profile</Text>

        {/* Stitch Account Card */}
        <View style={styles.card}>
          {loadingProfile && !user ? (
            <View style={{ paddingVertical: 14, alignItems: "center" }}>
              <ActivityIndicator size="small" color={Colors.primary} />
            </View>
          ) : (
            <View style={styles.profileRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {getInitials(user?.display_name, user?.email)}
                </Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.profileName} numberOfLines={1}>
                  {user?.display_name || user?.email?.split("@")[0] || "Home Chef"}
                </Text>
                <Text style={styles.profileEmail} numberOfLines={1}>
                  {user?.email || ""}
                </Text>
              </View>
            </View>
          )}

          <View style={styles.accountFooter}>
            {aiQuota ? (
              <View style={styles.quotaPill}>
                <Text style={styles.quotaText}>
                  {aiQuota.remaining} of {aiQuota.limit} AI scans left today
                </Text>
              </View>
            ) : (
              <View />
            )}

            <Pressable style={styles.signOutBtn} onPress={handleLogout}>
              <Text style={styles.signOutText}>Sign Out</Text>
            </Pressable>
          </View>
        </View>

        {/* Stitch Daily Nutrition Goals Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Daily Nutrition Goals</Text>
          <View style={styles.grid}>
            <View style={styles.field}>
              <Text style={styles.label}>Calories (kcal)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={kcal}
                onChangeText={setKcal}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Protein (g)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={protein}
                onChangeText={setProtein}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Carbs (g)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={carbs}
                onChangeText={setCarbs}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Fat (g)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={fat}
                onChangeText={setFat}
              />
            </View>
          </View>

          {savedToast ? (
            <View style={styles.toast}>
              <Ionicons name="checkmark-circle" size={16} color={Colors.primary} />
              <Text style={styles.toastText}>{savedToast}</Text>
            </View>
          ) : null}

          <Pressable style={styles.saveBtn} onPress={handleSaveTargets}>
            <Text style={styles.saveBtnText}>Save Goals</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 40, gap: 16 },
  pageTitle: {
    fontFamily: Fonts.sans,
    fontSize: 24,
    fontWeight: "800",
    color: Colors.ink,
    letterSpacing: -0.4,
    marginBottom: 2,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 18,
    gap: 16,
    ...CardShadow,
  },
  cardTitle: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: "700",
    color: Colors.ink,
  },
  profileRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: "700",
    color: Colors.white,
  },
  profileName: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: "700",
    color: Colors.ink,
  },
  profileEmail: { fontSize: 13, color: Colors.inkSecondary },
  accountFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap",
    paddingTop: 2,
  },
  quotaPill: {
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  quotaText: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.primary,
  },
  signOutBtn: {
    borderWidth: 1,
    borderColor: "#F2C6C3",
    backgroundColor: Colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
  },
  signOutText: { color: Colors.crimson, fontWeight: "700", fontSize: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  field: { width: "47.5%", gap: 5 },
  label: { fontSize: 12, fontWeight: "600", color: Colors.inkSecondary },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: "600",
    color: Colors.ink,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  toastText: { fontSize: 13, fontWeight: "600", color: Colors.primary },
  saveBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  saveBtnText: { color: Colors.white, fontWeight: "700", fontSize: 14 },
});
