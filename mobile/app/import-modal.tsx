import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import { useShareIntentContext } from "expo-share-intent";
import { api } from "@/lib/api";
import type { Ingredient, IngredientInput, RecipeSummary } from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

type Mode = "photo" | "voice" | "reel" | "manual";

const MODES: { key: Mode; label: string; icon: keyof typeof Ionicons.glyphMap; color: string }[] = [
  { key: "photo", label: "Scan Photo", icon: "camera-outline", color: Colors.herb },
  { key: "voice", label: "Speak", icon: "mic-outline", color: Colors.saffron },
  { key: "reel", label: "Paste / Link", icon: "document-text-outline", color: Colors.terracotta },
  { key: "manual", label: "Write", icon: "create-outline", color: Colors.ink },
];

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
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const handledShareRef = useRef(false);

  const [mode, setMode] = useState<Mode>("photo");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [sharedBanner, setSharedBanner] = useState("");

  // Voice recording state
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [voiceTitleHint, setVoiceTitleHint] = useState("");

  // Photo / Screenshot scan state
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [photoMime, setPhotoMime] = useState<string>("image/jpeg");
  const [photoTitleHint, setPhotoTitleHint] = useState("");

  // Reel / Caption state
  const [reelUrl, setReelUrl] = useState("");
  const [reelCaption, setReelCaption] = useState("");
  const [showCaptionBox, setShowCaptionBox] = useState(true);

  // Scratch dish state
  const [title, setTitle] = useState("");
  const [dishPhotoUri, setDishPhotoUri] = useState<string>("");
  const [servings, setServings] = useState("2");
  const [stepsText, setStepsText] = useState(
    "1. Prep ingredients.\n2. Cook until golden and serve."
  );
  const [ingQuery, setIngQuery] = useState("");
  const [ingOptions, setIngOptions] = useState<Ingredient[]>([]);
  const [items, setItems] = useState<IngredientInput[]>([]);
  const [preview, setPreview] = useState<RecipeSummary | null>(null);

  const runReelImport = useCallback(
    async (urlInput: string, captionInput: string) => {
      if (!urlInput.trim() && !captionInput.trim()) {
        setError("Paste a Reel link or recipe caption first.");
        return;
      }
      setError("");
      setSubmitting(true);
      setStatusMsg(
        captionInput.trim()
          ? "Extracting recipe & macros..."
          : "Fetching Reel recipe automatically..."
      );
      try {
        const job = await api.importReel(urlInput.trim(), captionInput.trim());
        for (let i = 0; i < 30; i++) {
          const latest = i === 0 ? job : await api.getImportJob(job.id);
          if (latest.status === "ready" && latest.dish_id) {
            router.replace(`/dish/${latest.dish_id}`);
            return;
          }
          if (latest.status === "failed") {
            setShowCaptionBox(true);
            setError(latest.error_message || "Could not read Reel automatically.");
            setSubmitting(false);
            setStatusMsg("");
            return;
          }
          await new Promise((r) => setTimeout(r, 300));
        }
        setError("Timed out — try again.");
      } catch (err) {
        setShowCaptionBox(true);
        setError(err instanceof Error ? err.message : "Failed to import reel");
      } finally {
        setSubmitting(false);
        setStatusMsg("");
      }
    },
    [router]
  );

  // Consume incoming Android Share Sheet intent (Instagram Reel link OR shared screenshot)
  useEffect(() => {
    if (!hasShareIntent || handledShareRef.current) return;
    handledShareRef.current = true;

    const firstImage = shareIntent.files?.find((f) => f.mimeType?.startsWith("image/"));
    if (firstImage?.path) {
      setMode("photo");
      setSharedBanner("Shared image ready to scan");
      const fileUri = firstImage.path.startsWith("file://") || firstImage.path.startsWith("content://")
        ? firstImage.path
        : `file://${firstImage.path}`;
      setPhotoUri(fileUri);
      setPhotoMime(firstImage.mimeType || "image/jpeg");
      new File(fileUri)
        .base64()
        .then((b64) => setPhotoBase64(b64))
        .catch(() => setError("Could not read shared image. Try picking it from Gallery."));
      resetShareIntent();
      return;
    }

    const sharedUrl = shareIntent.webUrl?.trim() || "";
    const rawText = shareIntent.text?.trim() || "";
    const urlFromText = rawText.match(/https?:\/\/\S+/i)?.[0] || "";
    const finalUrl = sharedUrl || urlFromText;
    const extraCaption = rawText.replace(finalUrl, "").trim();

    if (finalUrl || rawText) {
      setMode("reel");
      setReelUrl(finalUrl);
      if (extraCaption.length > 15) {
        setReelCaption(extraCaption);
        setShowCaptionBox(true);
      }
      setSharedBanner("Shared to ForkLab");
      resetShareIntent();
      runReelImport(finalUrl, extraCaption.length > 15 ? extraCaption : "");
    }
  }, [hasShareIntent, shareIntent, resetShareIntent, runReelImport]);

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
        setError("Microphone permission is needed.");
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
        setError("No audio saved — try again.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop recording");
    }
  }

  async function handleExtractVoice() {
    if (!recordedUri) return;
    setError("");
    setSubmitting(true);
    setStatusMsg("Extracting spoken recipe...");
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
      setError(err instanceof Error ? err.message : "Failed to extract recipe");
    } finally {
      setSubmitting(false);
      setStatusMsg("");
    }
  }

  async function pickFromGallery(forCover = false) {
    setError("");
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError("Gallery permission is needed.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      base64: !forCover,
      quality: 0.75,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      if (forCover) {
        setDishPhotoUri(asset.uri);
      } else {
        setPhotoUri(asset.uri);
        setPhotoBase64(asset.base64 || null);
        setPhotoMime(asset.mimeType || "image/jpeg");
      }
    }
  }

  async function takePhoto(forCover = false) {
    setError("");
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setError("Camera permission is needed.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      base64: !forCover,
      quality: 0.75,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      if (forCover) {
        setDishPhotoUri(asset.uri);
      } else {
        setPhotoUri(asset.uri);
        setPhotoBase64(asset.base64 || null);
        setPhotoMime(asset.mimeType || "image/jpeg");
      }
    }
  }

  function promptCoverPhoto() {
    Alert.alert("Dish Photo", "Add a cover photo for this recipe", [
      { text: "Take Photo", onPress: () => takePhoto(true) },
      { text: "Choose from Gallery", onPress: () => pickFromGallery(true) },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  async function handleExtractPhoto() {
    if (!photoBase64) {
      setError("Take a photo or pick a screenshot first.");
      return;
    }
    setError("");
    setSubmitting(true);
    setStatusMsg("Scanning ingredients & macros...");
    try {
      const res = await api.importFromImage(photoBase64, photoMime, photoTitleHint);
      router.replace(`/dish/${res.dish.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to scan photo");
    } finally {
      setSubmitting(false);
      setStatusMsg("");
    }
  }

  async function handleCreateManual() {
    if (!title.trim()) {
      setError("Enter a recipe name.");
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
        photo_uri: dishPhotoUri || undefined,
        servings: Number(servings) || 2,
        commit_message: "Initial recipe",
        steps,
        ingredients: items,
      });
      router.replace(`/dish/${res.dish.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save recipe");
    } finally {
      setSubmitting(false);
    }
  }

  const seconds = Math.floor((recorderState.durationMillis || 0) / 1000);
  const needsKeyHint = error.toLowerCase().includes("gemini api key");

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Clean 2x2 Mode Tile Picker */}
      <View style={styles.modeGrid}>
        {MODES.map((m) => {
          const active = mode === m.key;
          return (
            <Pressable
              key={m.key}
              style={[styles.modeTile, active && styles.modeTileActive]}
              onPress={() => {
                setMode(m.key);
                setError("");
                setStatusMsg("");
              }}
            >
              <Ionicons
                name={m.icon}
                size={20}
                color={active ? Colors.white : m.color}
              />
              <Text style={[styles.modeLabel, active && styles.modeLabelActive]}>
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {sharedBanner ? (
        <View style={styles.sharedPill}>
          <Ionicons name="share-social-outline" size={15} color={Colors.herb} />
          <Text style={styles.sharedPillText}>{sharedBanner}</Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          {needsKeyHint ? (
            <Pressable
              onPress={() => {
                router.dismiss();
                router.push("/(tabs)/settings");
              }}
            >
              <Text style={styles.errorLink}>Open Settings →</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {statusMsg ? (
        <View style={styles.statusBox}>
          <ActivityIndicator size="small" color={Colors.herb} />
          <Text style={styles.statusText}>{statusMsg}</Text>
        </View>
      ) : null}

      {/* MODE 1: REEL LINK (WITH AUTO-FETCH + OPTIONAL CAPTION FALLBACK) */}
      {mode === "reel" ? (
        <View style={styles.card}>
          <Text style={styles.hint}>
            Share any Reel directly from Instagram → ForkLab, or paste a link below.
          </Text>

          <Text style={styles.label}>Instagram Reel URL</Text>
          <TextInput
            style={styles.input}
            placeholder="https://instagram.com/reel/..."
            placeholderTextColor={Colors.inkMuted}
            value={reelUrl}
            onChangeText={setReelUrl}
            autoCapitalize="none"
          />

          <View style={styles.rowBetween}>
            <Pressable onPress={() => setShowCaptionBox((v) => !v)}>
              <Text style={styles.linkText}>
                {showCaptionBox ? "Hide caption box" : "+ Paste caption manually"}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setReelUrl("https://instagram.com/reel/smoky-tikka-wraps");
                setReelCaption(SAMPLE_CAPTION);
                setShowCaptionBox(true);
              }}
            >
              <Text style={styles.mutedLink}>Try sample</Text>
            </Pressable>
          </View>

          {showCaptionBox ? (
            <TextInput
              style={[styles.input, styles.multiline]}
              multiline
              numberOfLines={6}
              textAlignVertical="top"
              placeholder="Paste Reel caption if Instagram hid it..."
              placeholderTextColor={Colors.inkMuted}
              value={reelCaption}
              onChangeText={setReelCaption}
            />
          ) : null}

          <Pressable
            style={[styles.submitBtn, submitting && styles.disabled]}
            onPress={() => runReelImport(reelUrl, reelCaption)}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.submitText}>Import Recipe</Text>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* MODE 2: SCAN PHOTO / SCREENSHOT */}
      {mode === "photo" ? (
        <View style={styles.card}>
          <Text style={styles.hint}>
            Snap a recipe page or pick a Reel screenshot listing ingredients.
          </Text>

          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable style={styles.photoActionBtn} onPress={() => takePhoto(false)}>
              <Ionicons name="camera-outline" size={20} color={Colors.terracotta} />
              <Text style={styles.photoActionText}>Camera</Text>
            </Pressable>
            <Pressable style={styles.photoActionBtn} onPress={() => pickFromGallery(false)}>
              <Ionicons name="images-outline" size={20} color={Colors.herb} />
              <Text style={styles.photoActionText}>Gallery</Text>
            </Pressable>
          </View>

          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.previewImg} resizeMode="cover" />
          ) : (
            <View style={styles.photoPlaceholder}>
              <Ionicons name="scan-outline" size={30} color={Colors.inkMuted} />
              <Text style={styles.placeholderText}>No image selected</Text>
            </View>
          )}

          <TextInput
            style={styles.input}
            placeholder="Dish name (optional)"
            placeholderTextColor={Colors.inkMuted}
            value={photoTitleHint}
            onChangeText={setPhotoTitleHint}
          />

          <Pressable
            style={[styles.submitBtn, (!photoBase64 || submitting) && styles.disabled]}
            onPress={handleExtractPhoto}
            disabled={!photoBase64 || submitting}
          >
            {submitting ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.submitText}>Extract Recipe</Text>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* MODE 3: VOICE DICTATION */}
      {mode === "voice" ? (
        <View style={styles.card}>
          <Text style={styles.hint}>Speak ingredients &amp; steps in English or Hinglish.</Text>

          <View style={styles.voiceBox}>
            <Pressable
              style={[
                styles.micBtn,
                recorderState.isRecording ? styles.micBtnRecording : styles.micBtnIdle,
              ]}
              onPress={recorderState.isRecording ? stopRecording : startRecording}
            >
              <Ionicons
                name={recorderState.isRecording ? "stop" : "mic"}
                size={32}
                color={Colors.white}
              />
            </Pressable>

            <Text style={styles.voiceTitle}>
              {recorderState.isRecording
                ? `Recording · ${seconds}s`
                : recordedUri
                ? "Ready to extract"
                : "Tap mic to speak"}
            </Text>
          </View>

          <TextInput
            style={styles.input}
            placeholder="Dish name (optional)"
            placeholderTextColor={Colors.inkMuted}
            value={voiceTitleHint}
            onChangeText={setVoiceTitleHint}
          />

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
              <Text style={styles.submitText}>Extract Spoken Recipe</Text>
            )}
          </Pressable>
        </View>
      ) : null}

      {/* MODE 4: WRITE FROM SCRATCH (+ OPTIONAL COVER PHOTO) */}
      {mode === "manual" ? (
        <View style={styles.card}>
          <Pressable style={styles.coverPicker} onPress={promptCoverPhoto}>
            {dishPhotoUri ? (
              <Image source={{ uri: dishPhotoUri }} style={styles.coverPreview} resizeMode="cover" />
            ) : (
              <View style={styles.coverPickerInner}>
                <Ionicons name="camera-outline" size={22} color={Colors.terracotta} />
                <Text style={styles.coverPickerText}>Add Dish Photo (optional)</Text>
              </View>
            )}
          </Pressable>

          <Text style={styles.label}>Recipe Name</Text>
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

          <Text style={styles.label}>Add Ingredients</Text>
          <TextInput
            style={styles.input}
            placeholder="Search paneer, dahi, ghee, chicken..."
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
                <Ionicons name="close-circle" size={18} color={Colors.inkMuted} />
              </Pressable>
            </View>
          ))}

          {preview ? (
            <View style={styles.macroPreview}>
              <Text style={styles.macroPreviewText}>
                {Math.round(preview.per_serving_macros.kcal)} kcal ·{" "}
                {Math.round(preview.per_serving_macros.protein_g)}g P ·{" "}
                {Math.round(preview.per_serving_macros.carbs_g)}g C ·{" "}
                {Math.round(preview.per_serving_macros.fat_g)}g F
              </Text>
            </View>
          ) : null}

          <Text style={styles.label}>Steps</Text>
          <TextInput
            style={[styles.input, { minHeight: 88 }]}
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
            <Text style={styles.submitText}>{submitting ? "Saving..." : "Save Recipe"}</Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.parchment },
  content: { padding: 16, gap: 14, paddingBottom: 42 },
  modeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  modeTile: {
    width: "48%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    ...CardShadow,
  },
  modeTileActive: {
    backgroundColor: Colors.ink,
    borderColor: Colors.ink,
  },
  modeLabel: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  modeLabelActive: { color: Colors.white },
  sharedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: Colors.herbSoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  sharedPillText: { fontSize: 12, fontWeight: "700", color: Colors.herb },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 18,
    gap: 12,
    ...CardShadow,
  },
  hint: { fontSize: 13, color: Colors.inkSecondary, lineHeight: 19 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  linkText: { fontSize: 13, fontWeight: "700", color: Colors.terracotta },
  mutedLink: { fontSize: 13, fontWeight: "600", color: Colors.inkMuted },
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
  multiline: { minHeight: 130 },
  voiceBox: {
    alignItems: "center",
    paddingVertical: 20,
    gap: 12,
  },
  micBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    ...CardShadow,
  },
  micBtnIdle: { backgroundColor: Colors.terracotta },
  micBtnRecording: { backgroundColor: Colors.crimson },
  voiceTitle: { fontFamily: Fonts.serif, fontSize: 18, fontWeight: "700", color: Colors.ink },
  photoActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 12,
    paddingVertical: 13,
  },
  photoActionText: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  previewImg: {
    width: "100%",
    height: 210,
    borderRadius: 14,
  },
  photoPlaceholder: {
    height: 135,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.parchment,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  placeholderText: { fontSize: 13, color: Colors.inkMuted },
  coverPicker: {
    height: 120,
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.parchment,
  },
  coverPreview: { width: "100%", height: "100%" },
  coverPickerInner: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  coverPickerText: { fontSize: 13, fontWeight: "700", color: Colors.inkSecondary },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  ingChip: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  ingChipText: { fontSize: 12, fontWeight: "600", color: Colors.ink },
  ingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.parchment,
    padding: 8,
    borderRadius: 10,
  },
  ingName: { flex: 1, fontSize: 13, fontWeight: "600", color: Colors.ink },
  smallInput: {
    width: 60,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 6,
    fontFamily: Fonts.mono,
    fontSize: 13,
    textAlign: "center",
    color: Colors.ink,
  },
  macroPreview: {
    backgroundColor: Colors.herbSoft,
    padding: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  macroPreviewText: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "700", color: Colors.herb },
  statusBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.herbSoft,
    padding: 12,
    borderRadius: 12,
  },
  statusText: { fontSize: 13, color: Colors.herb, fontWeight: "600" },
  errorBox: {
    backgroundColor: Colors.crimsonSoft,
    padding: 12,
    borderRadius: 12,
    gap: 6,
  },
  errorText: { color: Colors.crimson, fontSize: 13, lineHeight: 18 },
  errorLink: { color: Colors.terracotta, fontSize: 13, fontWeight: "700" },
  submitBtn: {
    marginTop: 4,
    backgroundColor: Colors.terracotta,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
  },
  submitText: { color: Colors.white, fontWeight: "700", fontSize: 15 },
  disabled: { opacity: 0.55 },
});
