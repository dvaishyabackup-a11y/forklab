import { useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  api,
  getApiBaseUrl,
  getGeminiApiKey,
  getStorageMode,
  setApiBaseUrl,
  setGeminiApiKey,
  setStorageMode,
  type StorageMode,
} from "@/lib/api";
import { Colors, Fonts } from "@/constants/theme";

export default function SettingsScreen() {
  const [mode, setMode] = useState<StorageMode>("local");
  const [apiUrl, setApiUrl] = useState("");
  const [geminiKey, setGeminiKey] = useState("");
  const [healthStatus, setHealthStatus] = useState("");

  // Macro targets
  const [kcal, setKcal] = useState("2100");
  const [protein, setProtein] = useState("145");
  const [carbs, setCarbs] = useState("220");
  const [fat, setFat] = useState("65");

  useEffect(() => {
    getStorageMode().then(setMode);
    getApiBaseUrl().then(setApiUrl);
    getGeminiApiKey().then(setGeminiKey);
    api
      .getDailySummary()
      .then((res) => {
        setKcal(String(res.targets.daily_kcal_target));
        setProtein(String(res.targets.protein_target_g));
        setCarbs(String(res.targets.carbs_target_g));
        setFat(String(res.targets.fat_target_g));
      })
      .catch(() => {});
  }, []);

  async function switchMode(next: StorageMode) {
    await setStorageMode(next);
    setMode(next);
    setHealthStatus(
      next === "local"
        ? "On-Device mode active — 100% offline, zero hosting needed!"
        : "Cloud Server mode active — test your Go backend URL below."
    );
  }

  async function handleSaveGemini() {
    await setGeminiApiKey(geminiKey);
    Alert.alert(
      "Saved",
      geminiKey.trim()
        ? "Gemini API key saved privately on your phone. Healthier Swaps will now use Gemini Flash!"
        : "Gemini key cleared — using the built-in offline culinary swap engine."
    );
  }

  async function handleSaveUrl() {
    const saved = await setApiBaseUrl(apiUrl);
    setApiUrl(saved);
    setHealthStatus("Testing connection...");
    try {
      const h = await api.health();
      setHealthStatus(`Connected! Postgres: ${h.status.postgres} · Redis: ${h.status.redis}`);
    } catch (err) {
      setHealthStatus(
        `Could not reach ${saved}: ${err instanceof Error ? err.message : "network error"}`
      );
    }
  }

  async function handleSaveTargets() {
    try {
      await api.updateTargets({
        daily_kcal_target: Number(kcal) || 2000,
        protein_target_g: Number(protein) || 140,
        carbs_target_g: Number(carbs) || 220,
        fat_target_g: Number(fat) || 65,
      });
      Alert.alert("Saved", "Daily macro targets updated.");
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to save targets");
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Storage Mode Switcher */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>App Mode</Text>
        <Text style={styles.helper}>
          On-Device stores all recipes, Git diffs, and macros right on your phone with zero hosting.
          Switch to Cloud Server anytime if you deploy the Go backend.
        </Text>

        <View style={styles.segmentRow}>
          <Pressable
            style={[styles.segmentBtn, mode === "local" && styles.segmentActive]}
            onPress={() => switchMode("local")}
          >
            <Text style={[styles.segmentText, mode === "local" && styles.segmentTextActive]}>
              On-Device (Free)
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segmentBtn, mode === "remote" && styles.segmentActive]}
            onPress={() => switchMode("remote")}
          >
            <Text style={[styles.segmentText, mode === "remote" && styles.segmentTextActive]}>
              Cloud Go Server
            </Text>
          </Pressable>
        </View>

        {mode === "remote" ? (
          <View style={{ gap: 8, marginTop: 4 }}>
            <TextInput
              style={[styles.input, { fontFamily: Fonts.mono }]}
              value={apiUrl}
              onChangeText={setApiUrl}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="https://forklab-api.onrender.com"
            />
            <Pressable style={styles.primaryBtn} onPress={handleSaveUrl}>
              <Text style={styles.primaryBtnText}>Save &amp; Test /healthz</Text>
            </Pressable>
          </View>
        ) : null}

        {healthStatus ? (
          <View style={styles.statusBox}>
            <Text style={styles.statusText}>{healthStatus}</Text>
          </View>
        ) : null}
      </View>

      {/* Optional Gemini AI Key */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>AI Chef Swaps (Optional)</Text>
        <Text style={styles.helper}>
          Without a key, ForkLab uses the built-in offline culinary engine. Paste a free Gemini API
          key from aistudio.google.com to unlock custom AI swaps on any dish — stored only on your
          phone.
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
          <Text style={styles.secondaryBtnText}>Save Gemini Key</Text>
        </Pressable>
      </View>

      {/* Daily Macro Targets */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Daily Fitness Targets</Text>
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
          <Text style={styles.primaryBtnText}>Save Daily Targets</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.parchment },
  content: { padding: 16, gap: 14, paddingBottom: 36 },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 16,
    gap: 10,
  },
  cardTitle: { fontFamily: Fonts.serif, fontSize: 19, fontWeight: "700", color: Colors.ink },
  helper: { fontSize: 13, color: Colors.inkSecondary, lineHeight: 19 },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 10,
    padding: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: "center" },
  segmentActive: { backgroundColor: Colors.surface },
  segmentText: { fontSize: 13, fontWeight: "700", color: Colors.inkSecondary },
  segmentTextActive: { color: Colors.herb },
  label: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary, marginBottom: 4 },
  input: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.ink,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  field: { width: "48%" },
  primaryBtn: {
    backgroundColor: Colors.terracotta,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  herbBtn: {
    backgroundColor: Colors.herb,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  secondaryBtn: {
    backgroundColor: Colors.subtle,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  secondaryBtnText: { color: Colors.ink, fontWeight: "700", fontSize: 14 },
  primaryBtnText: { color: Colors.white, fontWeight: "700", fontSize: 14 },
  statusBox: { backgroundColor: Colors.herbSoft, padding: 10, borderRadius: 10 },
  statusText: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.herb, fontWeight: "600" },
});
