import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { api } from "@/lib/api";
import type { Ingredient, IngredientInput, RecipeSummary } from "@/lib/types";
import { Colors, Fonts } from "@/constants/theme";

const SAMPLE_CAPTION = `Smoky High-Protein Chicken Tikka Wraps
Serves: 2

Ingredients:
- 300g chicken breast
- 1 katori hung curd
- 1 tbsp desi ghee
- 1 medium onion

Method:
1. Toss chicken breast cubes with hung curd, spices, and lime.
2. Sear on high heat in ghee until charred at the edges.
3. Serve with sliced onions in warm rotis.`;

export default function ImportModalScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<"reel" | "manual">("reel");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Reel state
  const [reelUrl, setReelUrl] = useState("");
  const [reelCaption, setReelCaption] = useState("");

  // Scratch dish state
  const [title, setTitle] = useState("");
  const [servings, setServings] = useState("2");
  const [stepsText, setStepsText] = useState(
    "1. Prep and marinate ingredients.\n2. Cook until golden and aromatic."
  );
  const [ingQuery, setIngQuery] = useState("");
  const [ingOptions, setIngOptions] = useState<Ingredient[]>([]);
  const [items, setItems] = useState<IngredientInput[]>([]);
  const [preview, setPreview] = useState<RecipeSummary | null>(null);

  useEffect(() => {
    if (mode !== "manual") return;
    let active = true;
    api
      .searchIngredients(ingQuery, 8)
      .then((res) => {
        if (active) setIngOptions(res.ingredients || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode, ingQuery]);

  useEffect(() => {
    if (mode !== "manual" || items.length === 0) {
      setPreview(null);
      return;
    }
    const srv = Number(servings) || 1;
    const t = setTimeout(() => {
      api
        .previewRecipe(srv, items)
        .then((res) => setPreview(res.summary))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [mode, servings, items]);

  async function handleImportReel() {
    setError("");
    setSubmitting(true);
    setStatusMsg("Queuing Reel job in Redis...");
    try {
      const job = await api.importReel(reelUrl, reelCaption);
      setStatusMsg(`Worker status: ${job.status}`);
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 300));
        const latest = await api.getImportJob(job.id);
        setStatusMsg(`Worker status: ${latest.status}`);
        if (latest.status === "ready" && latest.dish_id) {
          router.replace(`/dish/${latest.dish_id}`);
          return;
        }
        if (latest.status === "failed") {
          setError(latest.error_message || "Import failed");
          setSubmitting(false);
          return;
        }
      }
      setError("Import timed out — pull to refresh Kitchen Library.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import reel");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateManual() {
    if (!title.trim()) {
      setError("Please enter a dish name.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const steps = stepsText
        .split("\n")
        .map((line) => line.replace(/^\d+[\.\)]\s*/, "").trim())
        .filter(Boolean)
        .map((instruction, idx) => ({ order: idx + 1, instruction }));

      const res = await api.createDish({
        title: title.trim(),
        status: "testing",
        servings: Number(servings) || 2,
        commit_message: "Initial recipe v1.0",
        steps,
        ingredients: items,
      });
      router.replace(`/dish/${res.dish.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create dish");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.segmentRow}>
        <Pressable
          style={[styles.segmentBtn, mode === "reel" && styles.segmentActive]}
          onPress={() => {
            setMode("reel");
            setError("");
          }}
        >
          <Text style={[styles.segmentText, mode === "reel" && styles.segmentTextActive]}>
            Instagram Reel
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segmentBtn, mode === "manual" && styles.segmentActive]}
          onPress={() => {
            setMode("manual");
            setError("");
          }}
        >
          <Text style={[styles.segmentText, mode === "manual" && styles.segmentTextActive]}>
            From Scratch
          </Text>
        </Pressable>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {mode === "reel" ? (
        <View style={styles.form}>
          <Text style={styles.label}>Instagram Reel URL</Text>
          <TextInput
            style={styles.input}
            placeholder="https://instagram.com/reel/..."
            placeholderTextColor={Colors.inkMuted}
            value={reelUrl}
            onChangeText={setReelUrl}
            autoCapitalize="none"
          />

          <View style={styles.labelRow}>
            <Text style={styles.label}>Reel Caption / Ingredient Text</Text>
            <Pressable
              onPress={() => {
                setReelUrl("https://instagram.com/reel/smoky-tikka-wraps");
                setReelCaption(SAMPLE_CAPTION);
              }}
            >
              <Text style={styles.linkText}>Load sample Reel</Text>
            </Pressable>
          </View>
          <TextInput
            style={[styles.input, styles.multiline]}
            multiline
            numberOfLines={7}
            textAlignVertical="top"
            placeholder="Paste Reel caption here to extract ingredients & macros as v1.0..."
            placeholderTextColor={Colors.inkMuted}
            value={reelCaption}
            onChangeText={setReelCaption}
          />

          {statusMsg ? (
            <View style={styles.statusBox}>
              <Text style={styles.statusText}>{statusMsg}</Text>
            </View>
          ) : null}

          <Pressable
            style={[styles.submitBtn, submitting && styles.disabled]}
            onPress={handleImportReel}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.submitText}>Import as v1.0</Text>
            )}
          </Pressable>
        </View>
      ) : (
        <View style={styles.form}>
          <Text style={styles.label}>Dish Name</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. High-Protein Paneer Bhurji"
            placeholderTextColor={Colors.inkMuted}
            value={title}
            onChangeText={setTitle}
          />

          <Text style={styles.label}>Servings</Text>
          <TextInput
            style={[styles.input, { fontFamily: Fonts.mono }]}
            keyboardType="decimal-pad"
            value={servings}
            onChangeText={setServings}
          />

          <Text style={styles.label}>Search &amp; Add Ingredients</Text>
          <TextInput
            style={styles.input}
            placeholder="Search paneer, dahi, ghee, chicken, oats..."
            placeholderTextColor={Colors.inkMuted}
            value={ingQuery}
            onChangeText={setIngQuery}
          />

          <View style={styles.chipWrap}>
            {ingOptions.slice(0, 6).map((ing) => (
              <Pressable
                key={ing.id}
                style={styles.ingChip}
                onPress={() => {
                  setItems((prev) => [
                    ...prev,
                    {
                      ingredient_id: ing.id,
                      display_name: ing.name,
                      quantity: 100,
                      unit: "g",
                    },
                  ]);
                  setIngQuery("");
                }}
              >
                <Text style={styles.ingChipText}>+ {ing.name}</Text>
              </Pressable>
            ))}
          </View>

          {items.map((item, idx) => (
            <View key={`${item.display_name}-${idx}`} style={styles.ingRow}>
              <Text style={styles.ingName} numberOfLines={1}>
                {item.display_name}
              </Text>
              <TextInput
                style={styles.smallInput}
                keyboardType="decimal-pad"
                value={String(item.quantity)}
                onChangeText={(t) => {
                  const qty = Number(t) || 0;
                  setItems((prev) =>
                    prev.map((it, i) => (i === idx ? { ...it, quantity: qty } : it))
                  );
                }}
              />
              <TextInput
                style={styles.smallInput}
                value={item.unit}
                autoCapitalize="none"
                onChangeText={(u) =>
                  setItems((prev) =>
                    prev.map((it, i) => (i === idx ? { ...it, unit: u } : it))
                  )
                }
              />
              <Pressable
                onPress={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
              >
                <Text style={{ color: Colors.crimson, fontWeight: "700", paddingHorizontal: 6 }}>
                  ×
                </Text>
              </Pressable>
            </View>
          ))}

          {preview ? (
            <View style={styles.statusBox}>
              <Text style={styles.statusText}>
                Per serving: {Math.round(preview.per_serving_macros.kcal)} kcal ·{" "}
                {preview.per_serving_macros.protein_g}g P · ₹
                {preview.cost_per_serving_inr.toFixed(0)}/plate
              </Text>
            </View>
          ) : null}

          <Text style={styles.label}>Method Steps (one per line)</Text>
          <TextInput
            style={[styles.input, { minHeight: 90 }]}
            multiline
            textAlignVertical="top"
            value={stepsText}
            onChangeText={setStepsText}
          />

          <Pressable
            style={[styles.submitBtn, submitting && styles.disabled]}
            onPress={handleCreateManual}
            disabled={submitting}
          >
            <Text style={styles.submitText}>
              {submitting ? "Saving..." : "Create Dish v1.0"}
            </Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.parchment },
  content: { padding: 16, paddingBottom: 40 },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: "center",
  },
  segmentActive: { backgroundColor: Colors.surface },
  segmentText: { fontSize: 13, fontWeight: "600", color: Colors.inkSecondary },
  segmentTextActive: { color: Colors.terracotta },
  form: { gap: 10 },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  label: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.inkSecondary,
    marginTop: 4,
  },
  linkText: { fontSize: 12, fontWeight: "700", color: Colors.terracotta },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.ink,
  },
  multiline: { minHeight: 145 },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  ingChip: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  ingChipText: { fontSize: 12, fontWeight: "600", color: Colors.ink },
  ingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.surface,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  ingName: { flex: 1, fontSize: 13, fontWeight: "600", color: Colors.ink },
  smallInput: {
    width: 62,
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontFamily: Fonts.mono,
    fontSize: 13,
    textAlign: "center",
    color: Colors.ink,
  },
  statusBox: {
    backgroundColor: Colors.herbSoft,
    padding: 12,
    borderRadius: 10,
  },
  statusText: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    color: Colors.herb,
    fontWeight: "600",
  },
  errorBox: {
    backgroundColor: Colors.crimsonSoft,
    padding: 12,
    borderRadius: 10,
    marginBottom: 12,
  },
  errorText: { color: Colors.crimson, fontSize: 13 },
  submitBtn: {
    marginTop: 8,
    backgroundColor: Colors.terracotta,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  submitText: { color: Colors.white, fontWeight: "700", fontSize: 15 },
  disabled: { opacity: 0.6 },
});
