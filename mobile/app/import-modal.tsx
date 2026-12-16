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
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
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
import type { AIQuotaStatus, Ingredient, IngredientInput, RecipeSummary } from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

type Mode = "photo" | "voice" | "reel" | "manual";

const MODES: { key: Mode; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: "photo", label: "Scan", icon: "scan-outline" },
  { key: "voice", label: "Voice", icon: "mic-outline" },
  { key: "reel", label: "Reel", icon: "link-outline" },
  { key: "manual", label: "Write", icon: "create-outline" },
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
  const params = useLocalSearchParams<{ mode?: string }>();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const handledShareRef = useRef(false);

  const initialMode: Mode =
    params.mode === "voice" || params.mode === "reel" || params.mode === "manual"
      ? params.mode
      : "photo";
  const [mode, setMode] = useState<Mode>(initialMode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [sharedBanner, setSharedBanner] = useState("");
  const [aiQuota, setAiQuota] = useState<AIQuotaStatus>({
    used: 0,
    limit: 200,
    remaining: 200,
  });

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
  const [showCaptionBox, setShowCaptionBox] = useState(false);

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

  useEffect(() => {
    api
      .getMe()
      .then((res) => {
        if (res.ai_quota) setAiQuota(res.ai_quota);
      })
      .catch(() => {});
  }, []);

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
      const fileUri =
        firstImage.path.startsWith("file://") || firstImage.path.startsWith("content://")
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

    const sharedText = (shareIntent.webUrl || shareIntent.text || "").trim();
    if (sharedText) {
      setMode("reel");
      const urlMatch = sharedText.match(/https?:\/\/\S+/i);
      const finalUrl = urlMatch ? urlMatch[0] : "";
      const extraCaption = sharedText.replace(finalUrl, "").trim();
      setReelUrl(finalUrl);
      if (extraCaption.length > 15) {
        setReelCaption(extraCaption);
        setShowCaptionBox(true);
      }
      setSharedBanner("Shared from Instagram");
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
    }, 80);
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
    try {
      await recorder.stop();
      if (recorder.uri) {
        setRecordedUri(recorder.uri);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not stop recording");
    }
  }

  async function handleExtractVoice() {
    if (!recordedUri) {
      setError("Record your recipe first.");
      return;
    }
    setError("");
    setSubmitting(true);
    setStatusMsg("Transcribing & calculating macros...");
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

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      {/* Stitch Modal Top Header */}
      <View style={styles.modalHeader}>
        <Text style={styles.modalTitle}>Add Recipe</Text>
        <Pressable
          style={styles.closeBtn}
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityLabel="Close"
        >
          <Ionicons name="close" size={18} color={Colors.inkSecondary} />
        </Pressable>
      </View>

      {/* Stitch 4-Icon Horizontal Mode Switcher */}
      <View style={styles.modeBarWrap}>
        <View style={styles.modeBar}>
          {MODES.map((m) => {
            const active = mode === m.key;
            return (
              <Pressable
                key={m.key}
                style={[styles.modeTab, active && styles.modeTabActive]}
                onPress={() => {
                  setMode(m.key);
                  setError("");
                  setStatusMsg("");
                }}
              >
                <Ionicons
                  name={m.icon}
                  size={17}
                  color={active ? Colors.primary : Colors.inkSecondary}
                />
                <Text style={[styles.modeLabel, active && styles.modeLabelActive]}>
                  {m.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {sharedBanner ? (
          <View style={styles.sharedPill}>
            <Ionicons name="share-social-outline" size={14} color={Colors.primary} />
            <Text style={styles.sharedPillText}>{sharedBanner}</Text>
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={Colors.crimson} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {statusMsg ? (
          <View style={styles.statusBox}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={styles.statusText}>{statusMsg}</Text>
          </View>
        ) : null}

        {/* MODE 1: SCAN PHOTO (Stitch Dashed Dropzone) */}
        {mode === "photo" ? (
          <View style={{ gap: 14 }}>
            {photoUri ? (
              <View style={styles.card}>
                <Image source={{ uri: photoUri }} style={styles.previewImg} resizeMode="cover" />
                <TextInput
                  style={styles.input}
                  placeholder="Dish name (optional)"
                  placeholderTextColor={Colors.inkMuted}
                  value={photoTitleHint}
                  onChangeText={setPhotoTitleHint}
                />
                <Pressable
                  style={[styles.primaryBtn, (!photoBase64 || submitting) && styles.disabled]}
                  onPress={handleExtractPhoto}
                  disabled={!photoBase64 || submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color={Colors.white} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Extract Recipe</Text>
                  )}
                </Pressable>
              </View>
            ) : (
              <View style={styles.dropzone}>
                <View style={styles.dropIconCircle}>
                  <Ionicons name="scan-outline" size={26} color={Colors.primary} />
                </View>
                <Text style={styles.dropTitle}>Scan a Dish or Recipe</Text>
                <Text style={styles.dropSub}>
                  Capture a cookbook page, handwritten note, or plated meal.
                </Text>
                {aiQuota ? (
                  <View style={styles.quotaPill}>
                    <Text style={styles.quotaText}>
                      {aiQuota.remaining} of {aiQuota.limit} AI scans left today
                    </Text>
                  </View>
                ) : null}
              </View>
            )}
          </View>
        ) : null}

        {/* MODE 2: VOICE DICTATION */}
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
                  size={30}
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
                styles.primaryBtn,
                (!recordedUri || recorderState.isRecording || submitting) && styles.disabled,
              ]}
              onPress={handleExtractVoice}
              disabled={!recordedUri || recorderState.isRecording || submitting}
            >
              {submitting ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <Text style={styles.primaryBtnText}>Extract Spoken Recipe</Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {/* MODE 3: REEL LINK */}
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
              style={[styles.primaryBtn, submitting && styles.disabled]}
              onPress={() => runReelImport(reelUrl, reelCaption)}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <Text style={styles.primaryBtnText}>Import Recipe</Text>
              )}
            </Pressable>
          </View>
        ) : null}

        {/* MODE 4: WRITE FROM SCRATCH */}
        {mode === "manual" ? (
          <View style={styles.card}>
            <Pressable style={styles.coverPicker} onPress={promptCoverPhoto}>
              {dishPhotoUri ? (
                <Image source={{ uri: dishPhotoUri }} style={styles.coverPreview} resizeMode="cover" />
              ) : (
                <View style={styles.coverPickerInner}>
                  <Ionicons name="camera-outline" size={20} color={Colors.primary} />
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
              style={[styles.input, { minHeight: 86 }]}
              multiline
              textAlignVertical="top"
              value={stepsText}
              onChangeText={setStepsText}
            />

            <Pressable
              style={[styles.primaryBtn, submitting && styles.disabled]}
              onPress={handleCreateManual}
              disabled={submitting}
            >
              <Text style={styles.primaryBtnText}>{submitting ? "Saving..." : "Save Recipe"}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      {/* Stitch Bottom Action Footer for Scan Mode */}
      {mode === "photo" ? (
        <View style={styles.scanFooter}>
          <Pressable style={styles.uploadBtn} onPress={() => pickFromGallery(false)}>
            <Ionicons name="cloud-upload-outline" size={18} color={Colors.ink} />
            <Text style={styles.uploadBtnText}>Upload</Text>
          </Pressable>
          <Pressable style={styles.cameraBtn} onPress={() => takePhoto(false)}>
            <Ionicons name="camera-outline" size={18} color={Colors.white} />
            <Text style={styles.cameraBtnText}>Camera</Text>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.surface },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 12,
  },
  modalTitle: {
    fontFamily: Fonts.sans,
    fontSize: 20,
    fontWeight: "800",
    color: Colors.ink,
    letterSpacing: -0.3,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.subtle,
    alignItems: "center",
    justifyContent: "center",
  },
  modeBarWrap: {
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  modeBar: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 9,
    borderRadius: 10,
  },
  modeTabActive: {
    backgroundColor: Colors.surface,
    ...CardShadow,
  },
  modeLabel: {
    fontSize: 11.5,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  modeLabelActive: {
    color: Colors.ink,
    fontWeight: "700",
  },
  content: { paddingHorizontal: 18, paddingBottom: 32, gap: 14 },
  dropzone: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    borderRadius: 18,
    backgroundColor: Colors.bg,
    paddingVertical: 46,
    paddingHorizontal: 24,
    alignItems: "center",
    gap: 10,
  },
  dropIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  dropTitle: {
    fontFamily: Fonts.sans,
    fontSize: 17,
    fontWeight: "700",
    color: Colors.ink,
  },
  dropSub: {
    fontSize: 13,
    color: Colors.inkSecondary,
    textAlign: "center",
    lineHeight: 19,
  },
  quotaPill: {
    marginTop: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  quotaText: {
    fontSize: 11.5,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  scanFooter: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSoft,
    backgroundColor: Colors.surface,
  },
  uploadBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  uploadBtnText: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  cameraBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: Colors.primary,
  },
  cameraBtnText: { fontSize: 14, fontWeight: "700", color: Colors.white },
  sharedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  sharedPillText: { fontSize: 12, fontWeight: "700", color: Colors.primary },
  card: {
    backgroundColor: Colors.bg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 16,
    gap: 12,
  },
  hint: { fontSize: 13, color: Colors.inkSecondary, lineHeight: 19 },
  label: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary, marginTop: 2 },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    color: Colors.ink,
  },
  multiline: { minHeight: 110 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  linkText: { fontSize: 13, fontWeight: "700", color: Colors.primary },
  mutedLink: { fontSize: 13, fontWeight: "600", color: Colors.inkMuted },
  previewImg: { width: "100%", height: 210, borderRadius: 14 },
  voiceBox: { alignItems: "center", gap: 12, paddingVertical: 16 },
  micBtn: {
    width: 74,
    height: 74,
    borderRadius: 37,
    alignItems: "center",
    justifyContent: "center",
    ...CardShadow,
  },
  micBtnIdle: { backgroundColor: Colors.primary },
  micBtnRecording: { backgroundColor: Colors.crimson },
  voiceTitle: { fontSize: 15, fontWeight: "700", color: Colors.ink },
  coverPicker: {
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  coverPreview: { width: "100%", height: 140 },
  coverPickerInner: {
    height: 68,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  coverPickerText: { fontSize: 13, fontWeight: "700", color: Colors.primary },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  ingChip: {
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  ingChipText: { fontSize: 12, fontWeight: "700", color: Colors.primary },
  ingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.surface,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  ingName: { flex: 1, fontSize: 13, fontWeight: "600", color: Colors.ink },
  smallInput: {
    width: 56,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 8,
    paddingVertical: 5,
    textAlign: "center",
    fontFamily: Fonts.mono,
    fontSize: 12,
    color: Colors.ink,
  },
  macroPreview: {
    backgroundColor: Colors.primarySoft,
    borderRadius: 11,
    padding: 11,
    alignItems: "center",
  },
  macroPreviewText: { fontFamily: Fonts.mono, fontSize: 12.5, fontWeight: "700", color: Colors.primary },
  primaryBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 2,
  },
  disabled: { opacity: 0.45 },
  primaryBtnText: { color: Colors.white, fontSize: 15, fontWeight: "700" },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.crimsonSoft,
    borderRadius: 11,
    padding: 12,
  },
  errorText: { flex: 1, color: Colors.crimson, fontSize: 13, fontWeight: "600" },
  statusBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.primarySoft,
    borderRadius: 11,
    padding: 12,
  },
  statusText: { color: Colors.primary, fontSize: 13, fontWeight: "600" },
});
