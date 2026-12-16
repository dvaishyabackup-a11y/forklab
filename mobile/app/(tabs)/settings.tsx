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
import { api, getApiBaseUrl, setApiBaseUrl } from "@/lib/api";
import { Colors, Fonts } from "@/constants/theme";

export default function SettingsScreen() {
  const [apiUrl, setApiUrl] = useState("");
  const [healthStatus, setHealthStatus] = useState<string>("");

  // Macro targets
  const [kcal, setKcal] = useState("2100");
  const [protein, setProtein] = useState("145");
  const [carbs, setCarbs] = useState("220");
  const [fat, setFat] = useState("65");

  useEffect(() => {
    getApiBaseUrl().then(setApiUrl);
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
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Go Backend Connection</Text>
        <Text style={styles.helper}>
          Use your laptop&apos;s local Wi-Fi IP (e.g. http://192.168.1.5:8080) when testing on
          Expo Go, or your GCP Cloud Run / GCE URL in production.
        </Text>
        <TextInput
          style={[styles.input, { fontFamily: Fonts.mono }]}
          value={apiUrl}
          onChangeText={setApiUrl}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="http://192.168.1.5:8080"
        />
        <Pressable style={styles.primaryBtn} onPress={handleSaveUrl}>
          <Text style={styles.primaryBtnText}>Save &amp; Test /healthz</Text>
        </Pressable>
        {healthStatus ? (
          <View style={styles.statusBox}>
            <Text style={styles.statusText}>{healthStatus}</Text>
          </View>
        ) : null}
      </View>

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
  content: { padding: 16, gap: 14 },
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
  primaryBtnText: { color: Colors.white, fontWeight: "700", fontSize: 14 },
  statusBox: { backgroundColor: Colors.subtle, padding: 10, borderRadius: 10 },
  statusText: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.ink },
});
