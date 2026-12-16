import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { File } from "expo-file-system";
import { Ionicons } from "@expo/vector-icons";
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
  const [mode, setMode] = useState<"voice" | "photo" | "reel" | "manual">("voice");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Voice recording state (expo-audio)
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [voiceTitleHint, setVoiceTitleHint] = useState("");

  // Photo / Screenshot scan state
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string>("image/jpeg");
  const [photoTitleHint, setPhotoTitleHint] = useState("");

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

  async function startRecording() {
    setError("");
    setStatusMsg("");
    setRecordedUri(null);
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setError("Microphone permission is needed to dictate a recipe.");
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start recording");
    }
  }

  async function stopRecording() {
    setError("");
    try {
      await recorder.stop();
      if (recorder.uri) {
        setRecordedUri(recorder.uri);
      } else {
        setError("Recording stopped, but no audio file was saved. Try again.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop recording");
    }
  }

  async function handleExtractVoice() {
    if (!recordedUri) {
      setError("Record your recipe voice note first.");
      return;
    }
    setError("");
    setSubmitting(true);
    setStatusMsg("Listening & extracting ingredients + macros with Gemini Audio...");
    try {
      const audioFile = new File(recordedUri);
      const base64 = await audioFile.base64();
      const mimeType = recordedUri.endsWith(".3gp")
        ? "audio/3gpp"
        : recordedUri.endsWith(".wav")
        ? "audio/wav"
        : "audio/mp4";
      const res = await api.importFromAudio(base64, mimeType, voiceTitleHint);
      router.replace(`/dish/${res.dish.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to extract recipe from voice note");
    } finally {
      setSubmitting(false);
      setStatusMsg("");
    }
  }

  async function pickFromGallery() {
    setError("");
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError("Gallery permission is needed to pick a recipe screenshot or photo.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      base64: true,
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setPhotoUri(asset.uri);
      setPhotoBase64(asset.base64 || null);
      setPhotoMime(asset.mimeType || "image/jpeg");
    }
  }

  async function takePhoto() {
    setError("");
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setError("Camera permission is needed to snap a photo of a recipe.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      base64: true,
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setPhotoUri(asset.uri);
      setPhotoBase64(asset.base64 || null);
      setPhotoMime(asset.mimeType || "image/jpeg");
    }
  }

  async function handleExtractPhoto() {
    if (!photoBase64) {
      setError("Take a photo or pick a screenshot first.");
      return;
    }
    setError("");
    setSubmitting(true);
    setStatusMsg("Reading ingredients & macros with Gemini Vision...");
    try {
      const res = await api.importFromImage(photoBase64, photoMime, photoTitleHint);
      router.replace(`/dish/${res.dish.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to extract recipe from photo");
    } finally {
      setSubmitting(false);
      setStatusMsg("");
    }
  }

  async function handleImportReel() {
    setError("");
    setSubmitting(true);
    setStatusMsg("Extracting ingredients into v1.0...");
    try {
      const job = await api.importReel(reelUrl, reelCaption);
      setStatusMsg(`Status: ${job.status}`);
      for (let i = 0; i < 30; i++) {
        const latest = i === 0 ? job : await api.getImportJob(job.id);
        setStatusMsg(`Status: ${latest.status}`);
        if (latest.status === "ready" && latest.dish_id) {
          router.replace(`/dish/${latest.dish_id}`);
          return;
        }
        if (latest.status === "failed") {
          setError(latest.error_message || "Import failed");
          setSubmitting(false);
          return;
        }
        await new Promise((r) => setTimeout(r, 300));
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

  const seconds = Math.floor((recorderState.durationMillis || 0) / 1000);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.segmentRow}>
        {[
          { key: "voice", label: "Voice" },
          { key: "photo", label: "Photo" },
          { key: "reel", label: "Reel" },
          { key: "manual", label: "Scratch" },
        ].map((t) => (
          <Pressable
            key={t.key}
            style={[styles.segmentBtn, mode === t.key && styles.segmentActive]}
            onPress={() => {
              setMode(t.key as "voice" | "photo" | "reel" | "manual");
              setError("");
              setStatusMsg("");
            }}
          >
            <Text style={[styles.segmentText, mode === t.key && styles.segmentTextActive]}>
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {/* MODE 1: SPEAK RECIPE BY VOICE (ENGLISH / HINGLISH) */}
      {mode === "voice" ? (
        <View style={styles.form}>
          <Text style={styles.helper}>
            Speak your dish, ingredients, and rough steps aloud in English or Hinglish — e.g.{" "}
            &ldquo;Paneer bhurji for 2: 250g low-fat paneer, 1 medium pyaaz, 2 tamatar, 1 tbsp
            ghee...&rdquo;
          </Text>

          <View style={styles.voiceCard}>
            <Pressable
              style={[
                styles.micBtn,
                recorderState.isRecording ? styles.micBtnRecording : styles.micBtnIdle,
              ]}
              onPress={recorderState.isRecording ? stopRecording : startRecording}
            >
              <Ionicons
                name={recorderState.isRecording ? "stop" : "mic"}
                size={34}
                color={Colors.white}
              />
            </Pressable>

            <Text style={styles.voiceTitle}>
              {recorderState.isRecording
                ? `Recording... ${seconds}s`
                : recordedUri
                ? "Voice note ready!"
                : "Tap mic to start speaking"}
            </Text>
            <Text style={styles.voiceSub}>
              {recorderState.isRecording
                ? "Tap stop when you finish naming ingredients"
                : recordedUri
                ? "Tap mic again to re-record, or extract below"
                : "Uses your free Gemini key in Settings"}
            </Text>
          </View>

          <Text style={styles.label}>Optional Dish Name Hint</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. High-Protein Egg Bhurji (optional)"
            placeholderTextColor={Colors.inkMuted}
            value={voiceTitleHint}
            onChangeText={setVoiceTitleHint}
          />

          {statusMsg ? (
            <View style={styles.statusBox}>
              <Text style={styles.statusText}>{statusMsg}</Text>
            </View>
          ) : null}

          <Pressable
            style={[
              styles.submitBtn,
              (!recordedUri || recorderState.isRecording || submitting) && styles.disabled,
            ]}
            onPress={handleExtractVoice}
            disabled={!recordedUri || recorderState.isRecording || submitting}
          >
            {submitting ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.submitText}>Extract Spoken Recipe as v1.0</Text>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* MODE 2: SCAN PHOTO / SCREENSHOT */}
      {mode === "photo" ? (
        <View style={styles.form}>
          <Text style={styles.helper}>
            Snap a cookbook page, handwritten note, or pick an Instagram Reel screenshot listing
            ingredients. Gemini Vision extracts the recipe &amp; calculates macros automatically.
          </Text>

          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable style={styles.photoActionBtn} onPress={takePhoto}>
              <Ionicons name="camera-outline" size={22} color={Colors.terracotta} />
              <Text style={styles.photoActionText}>Take Photo</Text>
            </Pressable>
            <Pressable style={styles.photoActionBtn} onPress={pickFromGallery}>
              <Ionicons name="images-outline" size={22} color={Colors.herb} />
              <Text style={styles.photoActionText}>Pick Screenshot</Text>
            </Pressable>
          </View>

          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.previewImg} resizeMode="cover" />
          ) : (
            <View style={styles.photoPlaceholder}>
              <Ionicons name="scan-outline" size={32} color={Colors.inkMuted} />
              <Text style={styles.placeholderText}>No recipe image selected yet</Text>
            </View>
          )}

          <Text style={styles.label}>Optional Dish Name Hint</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Mom's Dal Makhani (optional)"
            placeholderTextColor={Colors.inkMuted}
            value={photoTitleHint}
            onChangeText={setPhotoTitleHint}
          />

          {statusMsg ? (
            <View style={styles.statusBox}>
              <Text style={styles.statusText}>{statusMsg}</Text>
            </View>
          ) : null}

          <Pressable
            style={[styles.submitBtn, (!photoBase64 || submitting) && styles.disabled]}
            onPress={handleExtractPhoto}
            disabled={!photoBase64 || submitting}
          >
            {submitting ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.submitText}>Extract Recipe as v1.0</Text>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* MODE 3: REEL CAPTION IMPORT */}
      {mode === "reel" ? (
        <View style={styles.form}>
          <Text style={styles.label}>Instagram Reel URL (optional)</Text>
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
      ) : null}

      {/* MODE 4: CREATE FROM SCRATCH */}
      {mode === "manual" ? (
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
              <Pressable onPress={() => setItems((prev) => prev.filter((_, i) => i !== idx))}>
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
      ) : null}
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
  segmentText: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  segmentTextActive: { color: Colors.terracotta },
  helper: { fontSize: 13, color: Colors.inkSecondary, lineHeight: 19 },
  form: { gap: 10 },
  voiceCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    paddingVertical: 26,
    paddingHorizontal: 16,
    alignItems: "center",
    gap: 10,
  },
  micBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  micBtnIdle: { backgroundColor: Colors.terracotta },
  micBtnRecording: { backgroundColor: Colors.crimson },
  voiceTitle: { fontFamily: Fonts.serif, fontSize: 18, fontWeight: "700", color: Colors.ink },
  voiceSub: { fontSize: 12, color: Colors.inkMuted, textAlign: "center" },
  photoActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 12,
    paddingVertical: 14,
  },
  photoActionText: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  previewImg: {
    width: "100%",
    height: 220,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  photoPlaceholder: {
    height: 150,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  placeholderText: { fontSize: 13, color: Colors.inkMuted },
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
  disabled: { opacity: 0.55 },
});
