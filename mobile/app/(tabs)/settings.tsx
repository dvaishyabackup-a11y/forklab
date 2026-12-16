import { useCallback, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import {
  api,
  getApiBaseUrl,
  getAuthToken,
  getGeminiApiKey,
  getStorageMode,
  setApiBaseUrl,
  setGeminiApiKey,
  setStorageMode,
  type StorageMode,
} from "@/lib/api";
import type { AIQuotaStatus, UserAccount } from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

export default function SettingsScreen() {
  const [mode, setMode] = useState<StorageMode>("local");
  const [apiUrl, setApiUrl] = useState("");
  const [geminiKey, setGeminiKey] = useState("");
  const [healthStatus, setHealthStatus] = useState("");

  // Friends Beta Cloud Auth state
  const [user, setUser] = useState<UserAccount | null>(null);
  const [aiQuota, setAiQuota] = useState<AIQuotaStatus | null>(null);
  const [authTab, setAuthTab] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  // Daily goals
  const [kcal, setKcal] = useState("2100");
  const [protein, setProtein] = useState("145");
  const [carbs, setCarbs] = useState("220");
  const [fat, setFat] = useState("65");

  const refreshAll = useCallback(async () => {
    const m = await getStorageMode();
    setMode(m);
    setApiUrl(await getApiBaseUrl());
    setGeminiKey(await getGeminiApiKey());

    if (m === "remote") {
      const tok = await getAuthToken();
      if (tok) {
        try {
          const me = await api.getMe();
          setUser(me.user);
          setAiQuota(me.ai_quota);
        } catch {
          setUser(null);
          setAiQuota(null);
        }
      } else {
        setUser(null);
      }
    }

    try {
      const res = await api.getDailySummary();
      setKcal(String(res.targets.daily_kcal_target));
      setProtein(String(res.targets.protein_target_g));
      setCarbs(String(res.targets.carbs_target_g));
      setFat(String(res.targets.fat_target_g));
    } catch {}
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshAll();
    }, [refreshAll])
  );

  async function switchMode(next: StorageMode) {
    await setStorageMode(next);
    setMode(next);
    setHealthStatus(
      next === "local"
        ? "Offline On-Device mode active — all recipes stay on your phone."
        : "Friends Beta Cloud mode active — connect your server and sign in below."
    );
    await refreshAll();
  }

  async function handleSaveGemini() {
    await setGeminiApiKey(geminiKey);
    Alert.alert(
      "Saved",
      geminiKey.trim()
        ? "Gemini API key saved privately on your phone!"
        : "Gemini key cleared — using the built-in offline swap engine."
    );
  }

  async function handleSaveUrl() {
    const saved = await setApiBaseUrl(apiUrl);
    setApiUrl(saved);
    setHealthStatus("Checking server...");
    try {
      const h = await api.health();
      setHealthStatus(`Server reachable! DB: ${h.status.postgres}`);
      await refreshAll();
    } catch (err) {
      setHealthStatus(
        `Could not reach ${saved}: ${err instanceof Error ? err.message : "network error"}`
      );
    }
  }

  async function handleAuthSubmit() {
    if (!email.trim() || !password) {
      Alert.alert("Missing fields", "Enter your email and password (6+ characters).");
      return;
    }
    setAuthBusy(true);
    try {
      if (authTab === "register") {
        await api.register(email.trim(), password, displayName.trim());
      } else {
        await api.login(email.trim(), password);
      }
      setPassword("");
      await refreshAll();
      Alert.alert("Signed In", "Your recipes and macros are now synced to your account.");
    } catch (err) {
      Alert.alert("Auth Error", err instanceof Error ? err.message : "Failed to sign in");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setAiQuota(null);
    Alert.alert("Signed Out", "You have been signed out.");
  }

  async function handleSaveTargets() {
    try {
      await api.updateTargets({
        daily_kcal_target: Number(kcal) || 2000,
        protein_target_g: Number(protein) || 140,
        carbs_target_g: Number(carbs) || 220,
        fat_target_g: Number(fat) || 65,
      });
      Alert.alert("Saved", "Daily nutrition goals updated.");
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to save goals");
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Friends Beta Account Card FIRST when in Cloud mode */}
      {mode === "remote" ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Account</Text>
          {user ? (
            <View style={{ gap: 10 }}>
              <View style={styles.profileBox}>
                <Text style={styles.profileName}>{user.display_name}</Text>
                <Text style={styles.profileEmail}>{user.email}</Text>
                {aiQuota ? (
                  <Text style={styles.quotaText}>
                    AI Scans Left Today: {aiQuota.remaining} / {aiQuota.limit}
                  </Text>
                ) : null}
              </View>
              <Pressable style={styles.secondaryBtn} onPress={handleLogout}>
                <Text style={styles.secondaryBtnText}>Sign Out</Text>
              </Pressable>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={styles.segmentRow}>
                <Pressable
                  style={[styles.segmentBtn, authTab === "register" && styles.segmentActive]}
                  onPress={() => setAuthTab("register")}
                >
                  <Text style={[styles.segmentText, authTab === "register" && styles.segmentTextActive]}>
                    Create Account
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.segmentBtn, authTab === "login" && styles.segmentActive]}
                  onPress={() => setAuthTab("login")}
                >
                  <Text style={[styles.segmentText, authTab === "login" && styles.segmentTextActive]}>
                    Sign In
                  </Text>
                </Pressable>
              </View>

              {authTab === "register" ? (
                <TextInput
                  style={styles.input}
                  placeholder="Your Name"
                  placeholderTextColor={Colors.inkMuted}
                  value={displayName}
                  onChangeText={setDisplayName}
                />
              ) : null}

              <TextInput
                style={styles.input}
                placeholder="Email"
                placeholderTextColor={Colors.inkMuted}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
              />
              <TextInput
                style={styles.input}
                placeholder="Password (6+ characters)"
                placeholderTextColor={Colors.inkMuted}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
              />
              <Pressable
                style={[styles.primaryBtn, authBusy && { opacity: 0.6 }]}
                onPress={handleAuthSubmit}
                disabled={authBusy}
              >
                <Text style={styles.btnWhiteText}>
                  {authBusy
                    ? "Please wait..."
                    : authTab === "register"
                    ? "Create Account"
                    : "Sign In"}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : null}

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
        <Pressable style={styles.herbBtn} onPress={handleSaveTargets}>
          <Text style={styles.btnWhiteText}>Save Goals</Text>
        </Pressable>
      </View>

      {/* Storage & Connection Mode */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Storage &amp; AI Mode</Text>
        <View style={styles.segmentRow}>
          <Pressable
            style={[styles.segmentBtn, mode === "remote" && styles.segmentActive]}
            onPress={() => switchMode("remote")}
          >
            <Text style={[styles.segmentText, mode === "remote" && styles.segmentTextActive]}>
              Friends Beta Cloud
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segmentBtn, mode === "local" && styles.segmentActive]}
            onPress={() => switchMode("local")}
          >
            <Text style={[styles.segmentText, mode === "local" && styles.segmentTextActive]}>
              On Phone (Offline)
            </Text>
          </Pressable>
        </View>

        {mode === "local" ? (
          <View style={{ gap: 8, marginTop: 4 }}>
            <Text style={styles.helper}>
              Optional free Gemini key (aistudio.google.com) for Voice &amp; Photo scan.
            </Text>
            <TextInput
              style={[styles.input, { fontFamily: Fonts.mono }]}
              value={geminiKey}
              onChangeText={setGeminiKey}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              placeholder="AIza... (optional)"
              placeholderTextColor={Colors.inkMuted}
            />
            <Pressable style={styles.secondaryBtn} onPress={handleSaveGemini}>
              <Text style={styles.secondaryBtnText}>Save Key</Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 8, marginTop: 4 }}>
            <Text style={styles.helper}>Connected to ForkLab Cloud — no API key needed.</Text>
            <TextInput
              style={[styles.input, { fontFamily: Fonts.mono }]}
              value={apiUrl}
              onChangeText={setApiUrl}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="https://forklab-plum.vercel.app"
              placeholderTextColor={Colors.inkMuted}
            />
            <Pressable style={styles.secondaryBtn} onPress={handleSaveUrl}>
              <Text style={styles.secondaryBtnText}>Save &amp; Test Server</Text>
            </Pressable>
          </View>
        )}

        {healthStatus ? (
          <View style={styles.statusBox}>
            <Text style={styles.statusText}>{healthStatus}</Text>
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.parchment },
  content: { padding: 16, gap: 16, paddingBottom: 40 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 18,
    gap: 12,
    ...CardShadow,
  },
  cardTitle: { fontFamily: Fonts.serif, fontSize: 19, fontWeight: "700", color: Colors.ink },
  helper: { fontSize: 13, color: Colors.inkSecondary, lineHeight: 19 },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 12,
    padding: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: "center" },
  segmentActive: { backgroundColor: Colors.surface },
  segmentText: { fontSize: 13, fontWeight: "700", color: Colors.inkSecondary },
  segmentTextActive: { color: Colors.ink },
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
  primaryBtn: {
    backgroundColor: Colors.terracotta,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  herbBtn: {
    backgroundColor: Colors.herb,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  secondaryBtn: {
    backgroundColor: Colors.subtle,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  secondaryBtnText: { color: Colors.ink, fontWeight: "700", fontSize: 14 },
  btnWhiteText: { color: Colors.white, fontWeight: "700", fontSize: 14 },
  statusBox: { backgroundColor: Colors.herbSoft, padding: 12, borderRadius: 12 },
  statusText: { fontSize: 13, color: Colors.herb, fontWeight: "600" },
  profileBox: { backgroundColor: Colors.parchment, padding: 14, borderRadius: 12, gap: 4 },
  profileName: { fontFamily: Fonts.serif, fontSize: 18, fontWeight: "700", color: Colors.ink },
  profileEmail: { fontSize: 13, color: Colors.inkSecondary },
  quotaText: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.herb, marginTop: 4 },
});
