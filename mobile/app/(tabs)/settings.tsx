import { useCallback, useEffect, useState } from "react";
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
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, getAuthToken, getCachedUser } from "@/lib/api";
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
  const [user, setUser] = useState<UserAccount | null>(null);
  const [aiQuota, setAiQuota] = useState<AIQuotaStatus | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savedToast, setSavedToast] = useState("");

  // Daily goals (matched to backend defaults until live targets load)
  const [kcal, setKcal] = useState("2000");
  const [protein, setProtein] = useState("140");
  const [carbs, setCarbs] = useState("220");
  const [fat, setFat] = useState("65");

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
    }

    const [meRes, summaryRes] = await Promise.allSettled([
      api.getMe(),
      api.getDailySummary(),
    ]);

    if (meRes.status === "fulfilled") {
      setUser(meRes.value.user);
      setAiQuota(meRes.value.ai_quota);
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

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useFocusEffect(
    useCallback(() => {
      refreshAll();
    }, [refreshAll])
  );

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setAiQuota(null);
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Profile & Account Card */}
      <View style={styles.card}>
        {loadingProfile && !user ? (
          <View style={{ paddingVertical: 16, alignItems: "center" }}>
            <ActivityIndicator size="small" color={Colors.terracotta} />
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

        {aiQuota ? (
          <View style={styles.quotaPill}>
            <Ionicons name="sparkles-outline" size={14} color={Colors.herb} />
            <Text style={styles.quotaText}>
              {aiQuota.remaining} of {aiQuota.limit} AI scans left today
            </Text>
          </View>
        ) : null}

        <Pressable style={styles.signOutBtn} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={17} color={Colors.crimson} />
          <Text style={styles.signOutText}>Sign Out</Text>
        </Pressable>
      </View>

      {/* Daily Nutrition Goals */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Daily Nutrition Goals</Text>
        <View style={styles.grid}>
          <View style={styles.field}>
            <Text style={styles.label}>Calories (kcal)</Text>
            <TextInput style={styles.input} keyboardType="numeric" value={kcal} onChangeText={setKcal} />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Protein (g)</Text>
            <TextInput style={styles.input} keyboardType="numeric" value={protein} onChangeText={setProtein} />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Carbs (g)</Text>
            <TextInput style={styles.input} keyboardType="numeric" value={carbs} onChangeText={setCarbs} />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Fat (g)</Text>
            <TextInput style={styles.input} keyboardType="numeric" value={fat} onChangeText={setFat} />
          </View>
        </View>

        {savedToast ? (
          <View style={styles.toast}>
            <Ionicons name="checkmark-circle" size={15} color={Colors.herb} />
            <Text style={styles.toastText}>{savedToast}</Text>
          </View>
        ) : null}

        <Pressable style={styles.herbBtn} onPress={handleSaveTargets}>
          <Text style={styles.btnWhiteText}>Save Goals</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.parchment },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 18,
    gap: 14,
    ...CardShadow,
  },
  cardTitle: { fontFamily: Fonts.serif, fontSize: 19, fontWeight: "700", color: Colors.ink },
  profileRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.terracottaSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontFamily: Fonts.serif, fontSize: 20, fontWeight: "700", color: Colors.terracotta },
  profileName: { fontFamily: Fonts.serif, fontSize: 20, fontWeight: "700", color: Colors.ink },
  profileEmail: { fontSize: 13, color: Colors.inkSecondary },
  quotaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: Colors.herbSoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  quotaText: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.herb },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: Colors.crimsonSoft,
    paddingVertical: 12,
    borderRadius: 12,
  },
  signOutText: { color: Colors.crimson, fontWeight: "700", fontSize: 14 },
  label: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary, marginBottom: 4 },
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
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  field: { width: "47%" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.herbSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  toastText: { fontSize: 13, fontWeight: "600", color: Colors.herb },
  herbBtn: {
    backgroundColor: Colors.herb,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  btnWhiteText: { color: Colors.white, fontWeight: "700", fontSize: 14 },
});
