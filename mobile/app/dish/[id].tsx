import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { Ionicons } from "@expo/vector-icons";
import { api, getCachedDishDetailSync } from "@/lib/api";
import { resolveDishPhoto } from "@/lib/dishPhotos";
import type {
  CookLog,
  Dish,
  Ingredient,
  IngredientInput,
  RecipeSummary,
  RecipeVersion,
  VersionDiff,
} from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";
import { HealthierTweaksPanel } from "@/components/HealthierTweaksPanel";

const MEAL_SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;
const RATING_STEPS = [7, 8, 8.5, 9, 9.5, 10];

function friendlyBranchName(name: string) {
  return name.toLowerCase() === "main" ? "Original" : name;
}

function dishStatusStyle(status?: Dish["status"]) {
  if (status === "perfected") return { label: "Perfected", bg: Colors.primarySoft, text: Colors.primary };
  if (status === "testing") return { label: "Testing", bg: Colors.peachSoft, text: Colors.peachInk };
  return { label: "To Try", bg: Colors.subtle, text: Colors.inkSecondary };
}

export default function DishDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const cachedDetail = id ? getCachedDishDetailSync(id) : null;
  const cachedDefBranch =
    cachedDetail?.dish.branches?.find((b) => b.id === cachedDetail.dish.default_branch_id) ||
    cachedDetail?.dish.branches?.[0];
  const cachedHeadVersion = cachedDetail?.active_version || null;

  const [dish, setDish] = useState<Dish | null>(cachedDetail?.dish || null);
  const [versions, setVersions] = useState<RecipeVersion[]>(cachedDetail?.versions || []);
  const [selectedBranchId, setSelectedBranchId] = useState(cachedDefBranch?.id || "");
  const [selectedVersionId, setSelectedVersionId] = useState(
    cachedHeadVersion?.id || cachedDefBranch?.head_version_id || ""
  );
  const [activeVersion, setActiveVersion] = useState<RecipeVersion | null>(cachedHeadVersion);
  const [scaleServings, setScaleServings] = useState(cachedHeadVersion?.servings || 2);
  const [cookLogs, setCookLogs] = useState<CookLog[]>(cachedDetail?.cook_logs || []);
  const [tab, setTab] = useState<"recipe" | "healthier" | "compare">("recipe");
  const [error, setError] = useState("");
  const selectedBranchRef = useRef(cachedDefBranch?.id || "");
  const hydratedVersionIdRef = useRef(cachedHeadVersion?.id || "");

  // Bottom sheets
  const [logSheetOpen, setLogSheetOpen] = useState(false);
  const [versionsSheetOpen, setVersionsSheetOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  // New variation name inside Versions sheet
  const [newBranchName, setNewBranchName] = useState("");

  // Log Meal sheet (supports any decimal serving like 0.25, 0.5, 0.75, 1.5)
  const [logSlot, setLogSlot] = useState<(typeof MEAL_SLOTS)[number]>("lunch");
  const [logServingsText, setLogServingsText] = useState("1");
  const logServings = Math.max(0.1, Number(logServingsText.replace(",", ".")) || 0);

  // Tasting notes
  const [rating, setRating] = useState(8.5);
  const [tasteNote, setTasteNote] = useState("");

  // Edit / Save New Version modal
  const [commitMsg, setCommitMsg] = useState("");
  const [editServings, setEditServings] = useState(
    cachedHeadVersion ? String(cachedHeadVersion.servings) : "2"
  );
  const [editSteps, setEditSteps] = useState(
    cachedHeadVersion
      ? (cachedHeadVersion.steps || []).map((s) => `${s.order}. ${s.instruction}`).join("\n")
      : ""
  );
  const [editItems, setEditItems] = useState<IngredientInput[]>(
    cachedHeadVersion
      ? (cachedHeadVersion.ingredients || []).map((vi) => ({
          ingredient_id: vi.ingredient_id,
          display_name: vi.display_name,
          quantity: vi.quantity,
          unit: vi.unit,
        }))
      : []
  );
  const [ingQuery, setIngQuery] = useState("");
  const [ingOptions, setIngOptions] = useState<Ingredient[]>([]);
  const [preview, setPreview] = useState<RecipeSummary | null>(null);

  // Compare tab
  const [diffFromId, setDiffFromId] = useState("");
  const [diffToId, setDiffToId] = useState("");
  const [diffResult, setDiffResult] = useState<VersionDiff | null>(null);

  const applyVersionState = useCallback((ver: RecipeVersion, logs: CookLog[]) => {
    hydratedVersionIdRef.current = ver.id;
    setActiveVersion(ver);
    setScaleServings(ver.servings);
    setCookLogs(logs);
    setEditServings(String(ver.servings));
    setEditSteps((ver.steps || []).map((s) => `${s.order}. ${s.instruction}`).join("\n"));
    setEditItems(
      (ver.ingredients || []).map((vi) => ({
        ingredient_id: vi.ingredient_id,
        display_name: vi.display_name,
        quantity: vi.quantity,
        unit: vi.unit,
      }))
    );
  }, []);

  const loadDish = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.getDish(id);
      setDish(res.dish);
      setVersions(res.versions || []);
      navigation.setOptions({ title: res.dish.title });

      const defBranch =
        res.dish.branches?.find((b) => b.id === res.dish.default_branch_id) ||
        res.dish.branches?.[0];
      if (defBranch && !selectedBranchRef.current) {
        selectedBranchRef.current = defBranch.id;
        setSelectedBranchId(defBranch.id);
        const headId = res.active_version?.id || defBranch.head_version_id || "";
        if (headId) setSelectedVersionId(headId);
      }

      if (res.active_version) {
        applyVersionState(res.active_version, res.cook_logs || []);
      }

      if (res.versions?.length >= 2) {
        setDiffFromId((prev) => prev || res.versions[res.versions.length - 1].id);
        setDiffToId((prev) => prev || res.versions[0].id);
      } else if (res.versions?.length === 1) {
        setDiffFromId((prev) => prev || res.versions[0].id);
        setDiffToId((prev) => prev || res.versions[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load recipe");
    }
  }, [id, navigation, applyVersionState]);

  useEffect(() => {
    loadDish();
  }, [loadDish]);

  useEffect(() => {
    if (!selectedVersionId || selectedVersionId === hydratedVersionIdRef.current) return;
    let active = true;
    Promise.all([api.getVersion(selectedVersionId), api.listCookLogs(selectedVersionId)])
      .then(([ver, logsRes]) => {
        if (!active) return;
        applyVersionState(ver, logsRes.cook_logs || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedVersionId, applyVersionState]);

  useEffect(() => {
    if (!editorOpen) return;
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
  }, [editorOpen, ingQuery]);

  useEffect(() => {
    if (!editorOpen || editItems.length === 0) return;
    const t = setTimeout(() => {
      api
        .previewRecipe(Number(editServings) || 1, editItems)
        .then((res) => setPreview(res.summary))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [editorOpen, editServings, editItems]);

  useEffect(() => {
    if (tab !== "compare" || !id || !diffFromId || !diffToId) return;
    let active = true;
    api
      .diffVersions(id, diffFromId, diffToId)
      .then((res) => {
        if (active) setDiffResult(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, id, diffFromId, diffToId]);

  const activeBranch = useMemo(
    () => dish?.branches?.find((b) => b.id === selectedBranchId) || dish?.branches?.[0],
    [dish, selectedBranchId]
  );

  const branchVersions = useMemo(
    () => versions.filter((v) => v.branch_id === selectedBranchId),
    [versions, selectedBranchId]
  );

  async function pickDishPhoto(useCamera: boolean) {
    if (!dish) return;
    const perm = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", `Allow ${useCamera ? "camera" : "gallery"} access to add a dish photo.`);
      return;
    }
    const result = useCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.8 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });

    if (!result.canceled && result.assets[0]?.uri) {
      const uri = result.assets[0].uri;
      await api.updateDishPhoto(dish.id, uri);
      setDish((prev) => (prev ? { ...prev, photo_uri: uri } : prev));
    }
  }

  function handleChangePhoto() {
    Alert.alert("Recipe Photo", "Choose how to add a photo", [
      { text: "Take Photo", onPress: () => pickDishPhoto(true) },
      { text: "Choose from Gallery", onPress: () => pickDishPhoto(false) },
      { text: "Cancel", style: "cancel" },
    ]);
  }

  async function handleScale(nextServings: number) {
    const rounded = Math.round(nextServings * 10) / 10;
    if (!selectedVersionId || rounded < 0.5 || rounded > 12) return;
    setScaleServings(rounded);
    try {
      const scaled = await api.getVersion(selectedVersionId, rounded);
      setActiveVersion(scaled);
    } catch {}
  }

  async function handleCreateVariation() {
    if (!dish || !newBranchName.trim()) return;
    try {
      const b = await api.createBranch(dish.id, newBranchName.trim(), selectedVersionId || undefined);
      setNewBranchName("");
      await loadDish();
      setSelectedBranchId(b.id);
      setVersionsSheetOpen(false);
      setEditorOpen(true);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Could not create variation");
    }
  }

  async function handleSaveNewVersion() {
    if (!dish || !selectedBranchId) return;
    try {
      const steps = editSteps
        .split("\n")
        .map((line) => line.replace(/^\d+[\.\)]\s*/, "").trim())
        .filter(Boolean)
        .map((instruction, i) => ({ order: i + 1, instruction }));

      const created = await api.createVersion(dish.id, {
        branch_id: selectedBranchId,
        commit_message: commitMsg.trim() || "Updated recipe",
        servings: Number(editServings) || 2,
        steps,
        ingredients: editItems,
      });

      setCommitMsg("");
      setEditorOpen(false);
      await loadDish();
      setDiffFromId(selectedVersionId);
      setDiffToId(created.id);
      setSelectedVersionId(created.id);
      setTab("compare");
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to save version");
    }
  }

  async function handleLogMeal() {
    if (!activeVersion) return;
    try {
      const logged = await api.logMeal({
        version_id: activeVersion.id,
        meal_slot: logSlot,
        servings: logServings,
      });
      setLogSheetOpen(false);
      Alert.alert(
        "Logged to Today",
        `${Math.round(logged.snapshot_macros.kcal)} kcal · ${Math.round(logged.snapshot_macros.protein_g)}g protein`
      );
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to log meal");
    }
  }

  async function handleSaveTastingNote() {
    if (!selectedVersionId) return;
    try {
      const cl = await api.createCookLog(selectedVersionId, {
        rating,
        notes: tasteNote.trim(),
        flavor_profile: {},
      });
      setCookLogs((prev) => [cl, ...prev]);
      setTasteNote("");
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to save note");
    }
  }

  if (!dish || !activeVersion) {
    return (
      <View style={styles.center}>
        {error ? (
          <Text style={{ color: Colors.crimson }}>{error}</Text>
        ) : (
          <ActivityIndicator size="large" color={Colors.terracotta} />
        )}
      </View>
    );
  }

  const photoSource = resolveDishPhoto(dish.photo_uri);
  const statusBadge = dishStatusStyle(dish.status);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Stitch Full-Bleed Hero Dish Photo + Floating Back & Change Buttons */}
        <View style={styles.heroWrap}>
          {photoSource ? (
            <>
              <Image source={photoSource} style={styles.heroImg} resizeMode="cover" />
              <Pressable style={styles.photoBtn} onPress={handleChangePhoto}>
                <Ionicons name="camera-outline" size={14} color={Colors.white} />
                <Text style={styles.photoBtnText}>Change</Text>
              </Pressable>
            </>
          ) : (
            <Pressable style={styles.heroFallback} onPress={handleChangePhoto}>
              <Ionicons name="camera-outline" size={30} color={Colors.primary} />
              <Text style={styles.heroFallbackText}>Add Dish Photo</Text>
            </Pressable>
          )}

          <Pressable
            style={[styles.backBtn, { top: Math.max(insets.top, 12) + 6 }]}
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityLabel="Back"
          >
            <Ionicons name="arrow-back" size={20} color={Colors.ink} />
          </Pressable>
        </View>

        <View style={styles.body}>
          {/* Stitch Title + Status Badge Row */}
          <View style={styles.titleHeaderRow}>
            <Text style={styles.dishTitle}>{dish.title}</Text>
            <View style={[styles.statusPill, { backgroundColor: statusBadge.bg }]}>
              <Text style={[styles.statusPillText, { color: statusBadge.text }]}>
                {statusBadge.label}
              </Text>
            </View>
          </View>

          {/* Action Row: Version Dropdown + Forest Green Log Meal CTA */}
          <View style={styles.actionRow}>
            <Pressable style={styles.versionBtn} onPress={() => setVersionsSheetOpen(true)}>
              <Text style={styles.versionBtnText} numberOfLines={1}>
                {friendlyBranchName(activeBranch?.name || "main")} · {activeVersion.version_label}
              </Text>
              <Ionicons name="chevron-down" size={15} color={Colors.inkSecondary} />
            </Pressable>

            <Pressable style={styles.logCta} onPress={() => setLogSheetOpen(true)}>
              <Ionicons name="add-circle-outline" size={17} color={Colors.white} />
              <Text style={styles.logCtaText}>Log Meal</Text>
            </Pressable>
          </View>

          {/* Stitch 4-Column Macro Strip (Label on top, bold value below) */}
          <View style={styles.macroCard}>
            <View style={styles.macroCol}>
              <Text style={styles.macroLbl}>Calories</Text>
              <Text style={styles.macroVal}>{Math.round(activeVersion.per_serving_macros.kcal)}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.macroCol}>
              <Text style={styles.macroLbl}>Protein</Text>
              <Text style={styles.macroVal}>
                {Math.round(activeVersion.per_serving_macros.protein_g)}g
              </Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.macroCol}>
              <Text style={styles.macroLbl}>Carbs</Text>
              <Text style={styles.macroVal}>{Math.round(activeVersion.per_serving_macros.carbs_g)}g</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.macroCol}>
              <Text style={styles.macroLbl}>Fat</Text>
              <Text style={styles.macroVal}>{Math.round(activeVersion.per_serving_macros.fat_g)}g</Text>
            </View>
          </View>

          {/* Clean 3-Tab Switcher */}
          <View style={styles.segmentRow}>
            {[
              { key: "recipe", label: "Recipe" },
              { key: "healthier", label: "Healthier" },
              { key: "compare", label: `Compare (${versions.length})` },
            ].map((t) => (
              <Pressable
                key={t.key}
                style={[styles.segmentBtn, tab === t.key && styles.segmentActive]}
                onPress={() => setTab(t.key as "recipe" | "healthier" | "compare")}
              >
                <Text style={[styles.segmentText, tab === t.key && styles.segmentTextActive]}>
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* TAB 1: RECIPE */}
          {tab === "recipe" ? (
            <View style={{ gap: 16 }}>
              {/* Stitch Dedicated Servings Stepper Row */}
              <View style={styles.servingsRow}>
                <Text style={styles.servingsLabel}>Servings</Text>
                <View style={styles.stepper}>
                  <Pressable style={styles.stepBtn} onPress={() => handleScale(scaleServings - 0.5)}>
                    <Ionicons name="remove" size={16} color={Colors.ink} />
                  </Pressable>
                  <Text style={styles.stepValue}>{scaleServings} srv</Text>
                  <Pressable style={styles.stepBtn} onPress={() => handleScale(scaleServings + 0.5)}>
                    <Ionicons name="add" size={16} color={Colors.ink} />
                  </Pressable>
                </View>
              </View>

              {/* Ingredients */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Ingredients</Text>

                {(activeVersion.ingredients || []).map((ing, i) => (
                  <View key={ing.id || i} style={styles.ingRow}>
                    <Text style={styles.ingName}>{ing.display_name}</Text>
                    <Text style={styles.ingQty}>
                      {Number(ing.quantity.toFixed(2))} {ing.unit}
                    </Text>
                  </View>
                ))}

                <Pressable style={styles.editInlineBtn} onPress={() => setEditorOpen(true)}>
                  <Ionicons name="create-outline" size={15} color={Colors.ink} />
                  <Text style={styles.editInlineText}>Edit &amp; Save New Version</Text>
                </Pressable>
              </View>

              {/* Steps */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Steps</Text>
                {(activeVersion.steps || []).map((st) => (
                  <View key={st.order} style={styles.stepRow}>
                    <View style={styles.stepBubble}>
                      <Text style={styles.stepNum}>{st.order}</Text>
                    </View>
                    <Text style={styles.stepText}>{st.instruction}</Text>
                  </View>
                ))}
              </View>

              {/* Quick Rating & Notes */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Notes &amp; Rating</Text>
                <View style={styles.ratingRow}>
                  {RATING_STEPS.map((val) => (
                    <Pressable
                      key={val}
                      style={[styles.rateChip, rating === val && styles.rateChipActive]}
                      onPress={() => setRating(val)}
                    >
                      <Text style={[styles.rateChipText, rating === val && { color: Colors.white }]}>
                        ★ {val}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder="Add a quick note after cooking..."
                    placeholderTextColor={Colors.inkMuted}
                    value={tasteNote}
                    onChangeText={setTasteNote}
                  />
                  <Pressable style={styles.saveSmallBtn} onPress={handleSaveTastingNote}>
                    <Text style={styles.saveSmallText}>Save</Text>
                  </Pressable>
                </View>

                {cookLogs.map((cl) => (
                  <View key={cl.id} style={styles.noteCard}>
                    <Text style={styles.noteRating}>★ {cl.rating.toFixed(1)}</Text>
                    {cl.notes ? <Text style={styles.noteBody}>{cl.notes}</Text> : null}
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* TAB 2: HEALTHIER SWAPS */}
          {tab === "healthier" ? (
            <HealthierTweaksPanel
              dishId={dish.id}
              version={activeVersion}
              existingBranches={dish.branches || []}
              onSavedNewVersion={async (branchId, newVersionId) => {
                const prevId = selectedVersionId;
                await loadDish();
                setSelectedBranchId(branchId);
                setDiffFromId(prevId);
                setDiffToId(newVersionId);
                setSelectedVersionId(newVersionId);
                setTab("compare");
              }}
              onCustomizeInEditor={(ingredients, steps, msg) => {
                setEditItems(ingredients);
                setEditSteps(steps.map((s) => `${s.order}. ${s.instruction}`).join("\n"));
                setCommitMsg(msg);
                setEditorOpen(true);
              }}
            />
          ) : null}

          {/* TAB 3: COMPARE VERSIONS */}
          {tab === "compare" ? (
            <View style={{ gap: 14 }}>
              <View style={styles.card}>
                <Text style={styles.fieldLabel}>FROM</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {versions.map((v) => (
                    <Pressable
                      key={`from-${v.id}`}
                      style={[styles.verChip, diffFromId === v.id && styles.verChipActive]}
                      onPress={() => setDiffFromId(v.id)}
                    >
                      <Text style={[styles.verChipText, diffFromId === v.id && { color: Colors.white }]}>
                        {v.version_label}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>

                <Text style={styles.fieldLabel}>TO</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {versions.map((v) => (
                    <Pressable
                      key={`to-${v.id}`}
                      style={[styles.verChip, diffToId === v.id && styles.verChipActive]}
                      onPress={() => setDiffToId(v.id)}
                    >
                      <Text style={[styles.verChipText, diffToId === v.id && { color: Colors.white }]}>
                        {v.version_label}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>

              {diffResult ? (
                <>
                  <View style={styles.impactGrid}>
                    {[
                      { label: "Calories", d: diffResult.per_serving_impact.kcal, goodDown: true, unit: "" },
                      { label: "Protein", d: diffResult.per_serving_impact.protein_g, goodDown: false, unit: "g" },
                      { label: "Carbs", d: diffResult.per_serving_impact.carbs_g, goodDown: true, unit: "g" },
                      { label: "Fat", d: diffResult.per_serving_impact.fat_g, goodDown: true, unit: "g" },
                    ].map((m) => {
                      const improved = m.goodDown ? m.d.delta <= 0 : m.d.delta >= 0;
                      const sign = m.d.delta > 0 ? "+" : "";
                      return (
                        <View key={m.label} style={styles.impactCard}>
                          <Text style={styles.fieldLabel}>{m.label.toUpperCase()}</Text>
                          <Text style={styles.impactRange}>
                            {Math.round(m.d.from)} → {Math.round(m.d.to)}
                            {m.unit}
                          </Text>
                          <Text
                            style={[
                              styles.impactDelta,
                              { color: m.d.delta === 0 ? Colors.inkMuted : improved ? Colors.herb : Colors.crimson },
                            ]}
                          >
                            {sign}
                            {Math.round(m.d.delta)}
                            {m.unit}
                          </Text>
                        </View>
                      );
                    })}
                  </View>

                  <View style={styles.card}>
                    <Text style={styles.cardTitle}>Changes</Text>
                    {diffResult.ingredients.map((ing, i) => (
                      <View
                        key={i}
                        style={[
                          styles.diffRow,
                          ing.status === "added"
                            ? styles.diffAdded
                            : ing.status === "removed"
                            ? styles.diffRemoved
                            : ing.status === "modified"
                            ? styles.diffModified
                            : styles.diffUnchanged,
                        ]}
                      >
                        <Text style={styles.diffName}>
                          {ing.status === "added"
                            ? "+ "
                            : ing.status === "removed"
                            ? "− "
                            : ing.status === "modified"
                            ? "~ "
                            : ""}
                          {ing.display_name}
                        </Text>
                        <Text style={styles.diffGrams}>
                          {ing.status === "modified"
                            ? `${Math.round(ing.from_grams ?? 0)}g → ${Math.round(ing.to_grams ?? 0)}g`
                            : `${ing.delta_grams > 0 ? "+" : ""}${Math.round(ing.delta_grams)}g`}
                        </Text>
                      </View>
                    ))}
                  </View>
                </>
              ) : null}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* BOTTOM SHEET 1: LOG MEAL */}
      <Modal visible={logSheetOpen} transparent animationType="slide" onRequestClose={() => setLogSheetOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setLogSheetOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.rowBetween}>
              <Text style={styles.sheetTitle}>Log Meal</Text>
              <Pressable onPress={() => setLogSheetOpen(false)}>
                <Ionicons name="close" size={22} color={Colors.inkSecondary} />
              </Pressable>
            </View>

            <Text style={styles.fieldLabel}>MEAL</Text>
            <View style={styles.slotRow}>
              {MEAL_SLOTS.map((slot) => (
                <Pressable
                  key={slot}
                  style={[styles.slotPill, logSlot === slot && styles.slotPillActive]}
                  onPress={() => setLogSlot(slot)}
                >
                  <Text style={[styles.slotText, logSlot === slot && { color: Colors.white }]}>
                    {slot.charAt(0).toUpperCase() + slot.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={[styles.rowBetween, { marginTop: 4 }]}>
              <Text style={styles.fieldLabel}>SERVINGS (DECIMALS OK)</Text>
              <View style={styles.stepper}>
                <Pressable
                  style={styles.stepBtn}
                  onPress={() => {
                    const next = Math.max(0.25, Math.round((logServings - 0.25) * 100) / 100);
                    setLogServingsText(String(next));
                  }}
                >
                  <Ionicons name="remove" size={16} color={Colors.ink} />
                </Pressable>
                <TextInput
                  style={styles.stepInput}
                  keyboardType="decimal-pad"
                  value={logServingsText}
                  onChangeText={setLogServingsText}
                  selectTextOnFocus
                />
                <Pressable
                  style={styles.stepBtn}
                  onPress={() => {
                    const next = Math.min(10, Math.round((logServings + 0.25) * 100) / 100);
                    setLogServingsText(String(next));
                  }}
                >
                  <Ionicons name="add" size={16} color={Colors.ink} />
                </Pressable>
              </View>
            </View>

            <View style={styles.fractionRow}>
              {[
                { label: "¼", val: "0.25" },
                { label: "½", val: "0.5" },
                { label: "¾", val: "0.75" },
                { label: "1", val: "1" },
                { label: "1.5", val: "1.5" },
                { label: "2", val: "2" },
              ].map((p) => {
                const active = Math.abs(logServings - Number(p.val)) < 0.01;
                return (
                  <Pressable
                    key={p.val}
                    style={[styles.fractionPill, active && styles.fractionPillActive]}
                    onPress={() => setLogServingsText(p.val)}
                  >
                    <Text style={[styles.fractionText, active && { color: Colors.white }]}>
                      {p.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.logSummaryBox}>
              <Text style={styles.logSummaryText}>
                {Math.round(activeVersion.per_serving_macros.kcal * logServings)} kcal ·{" "}
                {Math.round(activeVersion.per_serving_macros.protein_g * logServings)}g P ·{" "}
                {Math.round(activeVersion.per_serving_macros.carbs_g * logServings)}g C ·{" "}
                {Math.round(activeVersion.per_serving_macros.fat_g * logServings)}g F
              </Text>
            </View>

            <Pressable style={styles.primaryBtn} onPress={handleLogMeal}>
              <Text style={styles.primaryBtnText}>Save to Today</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* BOTTOM SHEET 2: VARIATIONS & VERSIONS */}
      <Modal
        visible={versionsSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setVersionsSheetOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setVersionsSheetOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.rowBetween}>
              <Text style={styles.sheetTitle}>Variations</Text>
              <Pressable onPress={() => setVersionsSheetOpen(false)}>
                <Ionicons name="close" size={22} color={Colors.inkSecondary} />
              </Pressable>
            </View>

            <View style={styles.chipWrap}>
              {(dish.branches || []).map((b) => {
                const active = b.id === selectedBranchId;
                return (
                  <Pressable
                    key={b.id}
                    style={[styles.verChip, active && styles.verChipActive]}
                    onPress={() => {
                      setSelectedBranchId(b.id);
                      if (b.head_version_id) setSelectedVersionId(b.head_version_id);
                    }}
                  >
                    <Text style={[styles.verChipText, active && { color: Colors.white }]}>
                      {friendlyBranchName(b.name)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>VERSIONS</Text>
            <View style={styles.chipWrap}>
              {(branchVersions.length > 0 ? branchVersions : versions).map((v) => {
                const active = v.id === selectedVersionId;
                return (
                  <Pressable
                    key={v.id}
                    style={[styles.verChip, active && { backgroundColor: Colors.terracotta }]}
                    onPress={() => {
                      setSelectedVersionId(v.id);
                      setVersionsSheetOpen(false);
                    }}
                  >
                    <Text style={[styles.verChipText, active && { color: Colors.white }]}>
                      {v.version_label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>NEW VARIATION</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="e.g. high-protein or spicy"
                placeholderTextColor={Colors.inkMuted}
                value={newBranchName}
                onChangeText={setNewBranchName}
                autoCapitalize="none"
              />
              <Pressable style={styles.saveSmallBtn} onPress={handleCreateVariation}>
                <Text style={styles.saveSmallText}>Create</Text>
              </Pressable>
            </View>

            <Pressable
              style={styles.deleteDishBtn}
              onPress={() => {
                if (!dish) return;
                Alert.alert("Delete Recipe?", `Remove "${dish.title}" permanently?`, [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                      try {
                        await api.deleteDish(dish.id);
                        setVersionsSheetOpen(false);
                        router.replace("/(tabs)");
                      } catch (err) {
                        Alert.alert("Error", err instanceof Error ? err.message : "Could not delete recipe");
                      }
                    },
                  },
                ]);
              }}
            >
              <Ionicons name="trash-outline" size={16} color={Colors.crimson} />
              <Text style={styles.deleteDishText}>Delete Recipe</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* MODAL 3: EDIT & SAVE NEW VERSION */}
      <Modal visible={editorOpen} animationType="slide" onRequestClose={() => setEditorOpen(false)}>
        <View style={styles.editorScreen}>
          <View style={styles.editorHeader}>
            <Text style={styles.sheetTitle}>Edit Recipe</Text>
            <Pressable onPress={() => setEditorOpen(false)}>
              <Ionicons name="close" size={24} color={Colors.ink} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.editorContent} keyboardShouldPersistTaps="handled">
            {preview ? (
              <View style={styles.logSummaryBox}>
                <Text style={styles.logSummaryText}>
                  {Math.round(preview.per_serving_macros.kcal)} kcal ·{" "}
                  {Math.round(preview.per_serving_macros.protein_g)}g P ·{" "}
                  {Math.round(preview.per_serving_macros.carbs_g)}g C ·{" "}
                  {Math.round(preview.per_serving_macros.fat_g)}g F
                </Text>
              </View>
            ) : null}

            <Text style={styles.fieldLabel}>WHAT CHANGED?</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Swapped cream for hung curd"
              placeholderTextColor={Colors.inkMuted}
              value={commitMsg}
              onChangeText={setCommitMsg}
            />

            <Text style={styles.fieldLabel}>SERVINGS</Text>
            <TextInput
              style={[styles.input, { fontFamily: Fonts.mono }]}
              keyboardType="decimal-pad"
              value={editServings}
              onChangeText={setEditServings}
            />

            <Text style={styles.fieldLabel}>ADD INGREDIENT</Text>
            <TextInput
              style={styles.input}
              placeholder="Search paneer, hung curd, ghee..."
              placeholderTextColor={Colors.inkMuted}
              value={ingQuery}
              onChangeText={setIngQuery}
            />
            <View style={styles.chipWrap}>
              {ingOptions.slice(0, 6).map((ing) => (
                <Pressable
                  key={ing.id}
                  style={styles.verChip}
                  onPress={() => {
                    setEditItems((prev) => [
                      ...prev,
                      { ingredient_id: ing.id, display_name: ing.name, quantity: 100, unit: "g" },
                    ]);
                    setIngQuery("");
                  }}
                >
                  <Text style={styles.verChipText}>+ {ing.name}</Text>
                </Pressable>
              ))}
            </View>

            {editItems.map((item, idx) => (
              <View key={`${item.display_name}-${idx}`} style={styles.editIngRow}>
                <Text style={styles.editIngName} numberOfLines={1}>
                  {item.display_name}
                </Text>
                <TextInput
                  style={styles.tinyInput}
                  keyboardType="decimal-pad"
                  value={String(item.quantity)}
                  onChangeText={(q) =>
                    setEditItems((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, quantity: Number(q) || 0 } : it))
                    )
                  }
                />
                <TextInput
                  style={styles.tinyInput}
                  value={item.unit}
                  autoCapitalize="none"
                  onChangeText={(u) =>
                    setEditItems((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, unit: u } : it))
                    )
                  }
                />
                <Pressable onPress={() => setEditItems((prev) => prev.filter((_, i) => i !== idx))}>
                  <Ionicons name="close-circle" size={18} color={Colors.inkMuted} />
                </Pressable>
              </View>
            ))}

            <Text style={styles.fieldLabel}>STEPS</Text>
            <TextInput
              style={[styles.input, { minHeight: 110 }]}
              multiline
              textAlignVertical="top"
              value={editSteps}
              onChangeText={setEditSteps}
            />

            <Pressable style={styles.primaryBtn} onPress={handleSaveNewVersion}>
              <Text style={styles.primaryBtnText}>Save New Version</Text>
            </Pressable>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  scrollContent: { paddingBottom: 42 },
  center: { flex: 1, backgroundColor: Colors.bg, alignItems: "center", justifyContent: "center" },
  heroWrap: {
    width: "100%",
    height: 240,
    backgroundColor: Colors.primarySoft,
    position: "relative",
  },
  heroImg: { width: "100%", height: "100%" },
  heroFallback: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, paddingTop: 28 },
  heroFallbackText: { fontSize: 14, fontWeight: "700", color: Colors.primary },
  backBtn: {
    position: "absolute",
    left: 16,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    alignItems: "center",
    justifyContent: "center",
    ...CardShadow,
  },
  photoBtn: {
    position: "absolute",
    right: 14,
    bottom: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(22, 30, 26, 0.72)",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  photoBtnText: { fontSize: 12, fontWeight: "600", color: Colors.white },
  body: { paddingHorizontal: 18, paddingTop: 18, gap: 14 },
  titleHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  dishTitle: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 23,
    fontWeight: "800",
    color: Colors.ink,
    letterSpacing: -0.4,
    lineHeight: 28,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginTop: 3,
  },
  statusPillText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  versionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 12,
  },
  versionBtnText: { flex: 1, fontSize: 13.5, fontWeight: "700", color: Colors.ink },
  logCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  logCtaText: { color: Colors.white, fontSize: 13.5, fontWeight: "700" },
  macroCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    paddingVertical: 13,
    paddingHorizontal: 8,
    ...CardShadow,
  },
  macroCol: { flex: 1, alignItems: "center", gap: 3 },
  macroVal: { fontFamily: Fonts.sans, fontSize: 16, fontWeight: "800", color: Colors.ink },
  macroLbl: { fontSize: 11, fontWeight: "600", color: Colors.inkMuted },
  divider: { width: 1, height: 26, backgroundColor: Colors.borderSoft },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 12,
    padding: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: "center" },
  segmentActive: { backgroundColor: Colors.surface, ...CardShadow },
  segmentText: { fontSize: 13, fontWeight: "600", color: Colors.inkSecondary },
  segmentTextActive: { color: Colors.ink, fontWeight: "700" },
  servingsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  servingsLabel: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 18,
    gap: 12,
    ...CardShadow,
  },
  cardTitle: { fontFamily: Fonts.sans, fontSize: 16, fontWeight: "700", color: Colors.ink },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.subtle,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  stepValue: { fontFamily: Fonts.mono, fontSize: 13.5, fontWeight: "700", color: Colors.ink, minWidth: 42, textAlign: "center" },
  ingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSoft,
  },
  ingName: { flex: 1, fontSize: 14.5, fontWeight: "500", color: Colors.ink },
  ingQty: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "600", color: Colors.inkSecondary },
  editInlineBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: Colors.subtle,
    marginTop: 4,
  },
  editInlineText: { fontSize: 13, fontWeight: "700", color: Colors.ink },
  stepRow: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  stepBubble: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  stepNum: { fontFamily: Fonts.mono, fontSize: 11.5, fontWeight: "700", color: Colors.primary },
  stepText: { flex: 1, fontSize: 14.5, color: Colors.ink, lineHeight: 21 },
  ratingRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  rateChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.subtle,
  },
  rateChipActive: { backgroundColor: Colors.saffron },
  rateChipText: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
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
  saveSmallBtn: {
    backgroundColor: Colors.ink,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  saveSmallText: { color: Colors.white, fontWeight: "700", fontSize: 14 },
  noteCard: {
    backgroundColor: Colors.parchment,
    padding: 12,
    borderRadius: 12,
    gap: 4,
  },
  noteRating: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.saffron },
  noteBody: { fontSize: 14, color: Colors.ink, lineHeight: 20 },
  fieldLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, color: Colors.inkMuted },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  verChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.subtle,
  },
  verChipActive: { backgroundColor: Colors.ink },
  verChipText: { fontSize: 13, fontWeight: "700", color: Colors.inkSecondary },
  impactGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  impactCard: {
    width: "48%",
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 14,
    gap: 4,
    ...CardShadow,
  },
  impactRange: { fontFamily: Fonts.mono, fontSize: 14, fontWeight: "700", color: Colors.ink },
  impactDelta: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "700" },
  diffRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  diffAdded: { backgroundColor: Colors.herbSoft },
  diffRemoved: { backgroundColor: Colors.crimsonSoft },
  diffModified: { backgroundColor: Colors.saffronSoft },
  diffUnchanged: { backgroundColor: Colors.parchment },
  diffName: { fontSize: 14, fontWeight: "600", color: Colors.ink, flex: 1 },
  diffGrams: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.inkSecondary },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(26, 22, 20, 0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 34,
    gap: 12,
  },
  sheetTitle: { fontFamily: Fonts.serif, fontSize: 21, fontWeight: "700", color: Colors.ink },
  slotRow: { flexDirection: "row", gap: 8 },
  slotPill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.subtle,
    alignItems: "center",
  },
  slotPillActive: { backgroundColor: Colors.ink },
  slotText: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  logSummaryBox: {
    backgroundColor: Colors.herbSoft,
    padding: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  logSummaryText: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "700", color: Colors.herb },
  primaryBtn: {
    backgroundColor: Colors.terracotta,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 4,
  },
  primaryBtnText: { color: Colors.white, fontWeight: "700", fontSize: 15 },
  editorScreen: { flex: 1, backgroundColor: Colors.parchment },
  editorHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSoft,
    backgroundColor: Colors.surface,
  },
  editorContent: { padding: 16, gap: 12, paddingBottom: 42 },
  editIngRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.surface,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  editIngName: { flex: 1, fontSize: 13, fontWeight: "600", color: Colors.ink },
  tinyInput: {
    width: 60,
    backgroundColor: Colors.parchment,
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
  deleteDishBtn: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: Colors.crimsonSoft,
    paddingVertical: 12,
    borderRadius: 12,
  },
  deleteDishText: {
    color: Colors.crimson,
    fontSize: 14,
    fontWeight: "700",
  },
  stepInput: {
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: "700",
    color: Colors.ink,
    minWidth: 46,
    textAlign: "center",
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  fractionRow: {
    flexDirection: "row",
    gap: 6,
  },
  fractionPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.subtle,
    alignItems: "center",
  },
  fractionPillActive: {
    backgroundColor: Colors.terracotta,
  },
  fractionText: {
    fontFamily: Fonts.mono,
    fontSize: 13,
    fontWeight: "700",
    color: Colors.inkSecondary,
  },
});
