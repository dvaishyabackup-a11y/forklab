import { useCallback, useEffect, useMemo, useState } from "react";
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
import { useLocalSearchParams, useNavigation } from "expo-router";
import { api } from "@/lib/api";
import type {
  CookLog,
  Dish,
  Ingredient,
  IngredientInput,
  RecipeSummary,
  RecipeVersion,
  VersionDiff,
} from "@/lib/types";
import { Colors, Fonts } from "@/constants/theme";
import { HealthierTweaksPanel } from "@/components/HealthierTweaksPanel";

export default function DishLabScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();

  const [dish, setDish] = useState<Dish | null>(null);
  const [versions, setVersions] = useState<RecipeVersion[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [activeVersion, setActiveVersion] = useState<RecipeVersion | null>(null);
  const [scaleServings, setScaleServings] = useState(2);
  const [cookLogs, setCookLogs] = useState<CookLog[]>([]);
  const [tab, setTab] = useState<"recipe" | "healthier" | "commit" | "diff">("recipe");
  const [error, setError] = useState("");

  // Fork branch inline input
  const [forkOpen, setForkOpen] = useState(false);
  const [branchName, setBranchName] = useState("");

  // 1-tap meal logging
  const [logSlot, setLogSlot] = useState<"breakfast" | "lunch" | "dinner" | "snack">("lunch");
  const [logServings, setLogServings] = useState("1");

  // Tasting notes
  const [rating, setRating] = useState("8.5");
  const [tasteNote, setTasteNote] = useState("");

  // Tweak & Commit editor
  const [commitMsg, setCommitMsg] = useState("");
  const [commitLabel, setCommitLabel] = useState("");
  const [editServings, setEditServings] = useState("2");
  const [editSteps, setEditSteps] = useState("");
  const [editItems, setEditItems] = useState<IngredientInput[]>([]);
  const [ingQuery, setIngQuery] = useState("");
  const [ingOptions, setIngOptions] = useState<Ingredient[]>([]);
  const [preview, setPreview] = useState<RecipeSummary | null>(null);

  // Diff
  const [diffFromId, setDiffFromId] = useState("");
  const [diffToId, setDiffToId] = useState("");
  const [diffResult, setDiffResult] = useState<VersionDiff | null>(null);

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
      if (defBranch && !selectedBranchId) {
        setSelectedBranchId(defBranch.id);
        if (defBranch.head_version_id) setSelectedVersionId(defBranch.head_version_id);
      }
      if (res.versions?.length >= 2) {
        setDiffFromId((prev) => prev || res.versions[res.versions.length - 1].id);
        setDiffToId((prev) => prev || res.versions[0].id);
      } else if (res.versions?.length === 1) {
        setDiffFromId((prev) => prev || res.versions[0].id);
        setDiffToId((prev) => prev || res.versions[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dish");
    }
  }, [id, navigation, selectedBranchId]);

  useEffect(() => {
    loadDish();
  }, [loadDish]);

  useEffect(() => {
    if (!selectedVersionId) return;
    let active = true;
    Promise.all([api.getVersion(selectedVersionId), api.listCookLogs(selectedVersionId)])
      .then(([ver, logsRes]) => {
        if (!active) return;
        setActiveVersion(ver);
        setScaleServings(ver.servings);
        setCookLogs(logsRes.cook_logs || []);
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
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedVersionId]);

  useEffect(() => {
    if (tab !== "commit") return;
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
  }, [tab, ingQuery]);

  useEffect(() => {
    if (tab !== "commit" || editItems.length === 0) return;
    const t = setTimeout(() => {
      api
        .previewRecipe(Number(editServings) || 1, editItems)
        .then((res) => setPreview(res.summary))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [tab, editServings, editItems]);

  useEffect(() => {
    if (tab !== "diff" || !id || !diffFromId || !diffToId) return;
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

  const branchVersions = useMemo(
    () => versions.filter((v) => v.branch_id === selectedBranchId),
    [versions, selectedBranchId]
  );

  async function handleScale(n: number) {
    if (!selectedVersionId) return;
    setScaleServings(n);
    try {
      const scaled = await api.getVersion(selectedVersionId, n);
      setActiveVersion(scaled);
    } catch {}
  }

  async function handleForkBranch() {
    if (!dish || !branchName.trim()) return;
    try {
      const b = await api.createBranch(dish.id, branchName.trim(), selectedVersionId || undefined);
      setBranchName("");
      setForkOpen(false);
      await loadDish();
      setSelectedBranchId(b.id);
      setTab("commit");
      Alert.alert("Branch Created", `Switched to "${b.name}". Tweak ingredients and commit your variation.`);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to fork branch");
    }
  }

  async function handleCommit() {
    if (!dish || !selectedBranchId) return;
    try {
      const steps = editSteps
        .split("\n")
        .map((line) => line.replace(/^\d+[\.\)]\s*/, "").trim())
        .filter(Boolean)
        .map((instruction, i) => ({ order: i + 1, instruction }));

      const created = await api.createVersion(dish.id, {
        branch_id: selectedBranchId,
        version_label: commitLabel.trim() || undefined,
        commit_message: commitMsg.trim() || "Recipe tweak",
        servings: Number(editServings) || 2,
        steps,
        ingredients: editItems,
      });

      setCommitMsg("");
      setCommitLabel("");
      await loadDish();
      setDiffFromId(selectedVersionId);
      setDiffToId(created.id);
      setSelectedVersionId(created.id);
      setTab("diff");
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to commit");
    }
  }

  async function handleLogMeal() {
    if (!activeVersion) return;
    try {
      const logged = await api.logMeal({
        version_id: activeVersion.id,
        meal_slot: logSlot,
        servings: Number(logServings) || 1,
      });
      Alert.alert(
        "Logged to Today",
        `${logged.label}\n${Math.round(logged.snapshot_macros.kcal)} kcal · ${logged.snapshot_macros.protein_g}g protein · ₹${Math.round(logged.snapshot_cost_inr)}`
      );
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to log meal");
    }
  }

  async function handleSaveTastingNote() {
    if (!selectedVersionId) return;
    const score = Math.min(10, Math.max(0, Number(rating) || 8));
    try {
      const cl = await api.createCookLog(selectedVersionId, {
        rating: score,
        notes: tasteNote,
        flavor_profile: {},
      });
      setCookLogs((prev) => [cl, ...prev]);
      setTasteNote("");
      Alert.alert("Saved", "Tasting note attached to this commit.");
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

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Branch Switcher Row */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.branchRow}
      >
        {(dish.branches || []).map((b) => {
          const active = b.id === selectedBranchId;
          return (
            <Pressable
              key={b.id}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => {
                setSelectedBranchId(b.id);
                if (b.head_version_id) setSelectedVersionId(b.head_version_id);
              }}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                git:{b.name}
              </Text>
            </Pressable>
          );
        })}

        <Pressable
          style={[styles.chip, { borderColor: Colors.terracotta }]}
          onPress={() => setForkOpen((o) => !o)}
        >
          <Text style={[styles.chipText, { color: Colors.terracotta }]}>+ Fork</Text>
        </Pressable>
      </ScrollView>

      {forkOpen ? (
        <View style={styles.forkRow}>
          <TextInput
            style={[styles.input, { flex: 1, fontFamily: Fonts.mono }]}
            placeholder="high-protein / cafe-style"
            placeholderTextColor={Colors.inkMuted}
            value={branchName}
            onChangeText={setBranchName}
            autoCapitalize="none"
          />
          <Pressable style={styles.primaryBtn} onPress={handleForkBranch}>
            <Text style={styles.primaryBtnText}>Create</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Version Selector Pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.branchRow, { marginTop: 6 }]}
      >
        {(branchVersions.length > 0 ? branchVersions : versions).map((v) => {
          const active = v.id === selectedVersionId;
          return (
            <Pressable
              key={v.id}
              style={[styles.verPill, active && styles.verPillActive]}
              onPress={() => setSelectedVersionId(v.id)}
            >
              <Text style={[styles.verPillText, active && { color: Colors.terracotta }]}>
                {v.version_label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Macro & Cost Card */}
      <View style={styles.macroCard}>
        <View style={styles.macroGrid}>
          <View style={styles.macroCell}>
            <Text style={styles.metricLabel}>KCAL / SRV</Text>
            <Text style={styles.macroNum}>
              {Math.round(activeVersion.per_serving_macros.kcal)}
            </Text>
          </View>
          <View style={styles.macroCell}>
            <Text style={styles.metricLabel}>PROTEIN</Text>
            <Text style={[styles.macroNum, { color: Colors.herb }]}>
              {activeVersion.per_serving_macros.protein_g.toFixed(1)}g
            </Text>
          </View>
          <View style={styles.macroCell}>
            <Text style={styles.metricLabel}>CARBS / FAT</Text>
            <Text style={styles.macroSubNum}>
              {Math.round(activeVersion.per_serving_macros.carbs_g)}C ·{" "}
              {Math.round(activeVersion.per_serving_macros.fat_g)}F
            </Text>
          </View>
          <View style={styles.macroCell}>
            <Text style={styles.metricLabel}>COST</Text>
            <Text style={[styles.macroNum, { color: Colors.terracotta }]}>
              ₹{activeVersion.cost_per_serving_inr.toFixed(0)}
            </Text>
          </View>
        </View>

        {/* 1-Tap Log Meal Bar */}
        <View style={styles.logBar}>
          {(["breakfast", "lunch", "dinner", "snack"] as const).map((slot) => (
            <Pressable
              key={slot}
              style={[styles.slotBtn, logSlot === slot && styles.slotActive]}
              onPress={() => setLogSlot(slot)}
            >
              <Text style={[styles.slotText, logSlot === slot && { color: Colors.white }]}>
                {slot.slice(0, 1).toUpperCase() + slot.slice(1, 5)}
              </Text>
            </Pressable>
          ))}
          <TextInput
            style={styles.srvInput}
            keyboardType="decimal-pad"
            value={logServings}
            onChangeText={setLogServings}
          />
          <Pressable style={styles.herbBtn} onPress={handleLogMeal}>
            <Text style={styles.primaryBtnText}>Log Today</Text>
          </Pressable>
        </View>
      </View>

      {/* Segmented Tabs */}
      <View style={styles.segmentRow}>
        {[
          { key: "recipe", label: "Recipe" },
          { key: "healthier", label: "Healthier" },
          { key: "commit", label: "Commit" },
          { key: "diff", label: `Diff (${versions.length})` },
        ].map((t) => (
          <Pressable
            key={t.key}
            style={[styles.segmentBtn, tab === t.key && styles.segmentActive]}
            onPress={() => setTab(t.key as "recipe" | "healthier" | "commit" | "diff")}
          >
            <Text style={[styles.segmentText, tab === t.key && styles.segmentTextActive]}>
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* TAB: HEALTHIER SWAPS */}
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
            setTab("diff");
            Alert.alert("Healthier Branch Saved", "Comparing your original vs. healthier branch!");
          }}
          onCustomizeInEditor={(ingredients, steps, msg) => {
            setEditItems(ingredients);
            setEditSteps(steps.map((s) => `${s.order}. ${s.instruction}`).join("\n"));
            setCommitMsg(msg);
            setTab("commit");
          }}
        />
      ) : null}

      {/* TAB 1: RECIPE + SERVING SCALER + TASTING NOTES */}
      {tab === "recipe" ? (
        <View style={{ gap: 14 }}>
          <View style={styles.card}>
            <View style={styles.cardTitleRow}>
              <Text style={styles.cardTitle}>Ingredients</Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {[1, 2, 4, 6].map((n) => (
                  <Pressable
                    key={n}
                    style={[styles.scaleChip, scaleServings === n && styles.chipActive]}
                    onPress={() => handleScale(n)}
                  >
                    <Text
                      style={[
                        styles.scaleText,
                        scaleServings === n && styles.chipTextActive,
                      ]}
                    >
                      {n}x
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {(activeVersion.ingredients || []).map((ing, i) => (
              <View key={ing.id || i} style={styles.ingLine}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.ingTitle}>{ing.display_name}</Text>
                  {ing.confidence !== "exact" ? (
                    <Text style={styles.reviewTag}>{ing.confidence.replace("_", " ")}</Text>
                  ) : null}
                </View>
                <Text style={styles.ingQty}>
                  {ing.quantity} {ing.unit} ({ing.resolved_grams}g)
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Method</Text>
            {(activeVersion.steps || []).map((st) => (
              <View key={st.order} style={styles.stepRow}>
                <View style={styles.stepBubble}>
                  <Text style={styles.stepNum}>{st.order}</Text>
                </View>
                <Text style={styles.stepText}>{st.instruction}</Text>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Post-Cook Tasting Notes</Text>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
              <TextInput
                style={[styles.input, { width: 82, fontFamily: Fonts.mono }]}
                keyboardType="decimal-pad"
                value={rating}
                onChangeText={setRating}
                placeholder="8.5"
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="What should change in the next commit?"
                placeholderTextColor={Colors.inkMuted}
                value={tasteNote}
                onChangeText={setTasteNote}
              />
            </View>
            <Pressable style={styles.secondaryBtn} onPress={handleSaveTastingNote}>
              <Text style={styles.secondaryBtnText}>Save Tasting Note</Text>
            </Pressable>

            {cookLogs.map((cl) => (
              <View key={cl.id} style={styles.noteCard}>
                <Text style={styles.noteRating}>★ {cl.rating.toFixed(1)} / 10</Text>
                <Text style={styles.noteBody}>{cl.notes || "No note"}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* TAB 2: TWEAK & COMMIT */}
      {tab === "commit" ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Commit New Version</Text>
          {preview ? (
            <View style={styles.previewBanner}>
              <Text style={styles.previewText}>
                Live: {Math.round(preview.per_serving_macros.kcal)} kcal ·{" "}
                {preview.per_serving_macros.protein_g}g P · ₹
                {preview.cost_per_serving_inr.toFixed(0)}/plate
              </Text>
            </View>
          ) : null}

          <Text style={styles.label}>Commit Message</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Swap cream -> hung curd & add 50g paneer"
            placeholderTextColor={Colors.inkMuted}
            value={commitMsg}
            onChangeText={setCommitMsg}
          />

          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Version Label</Text>
              <TextInput
                style={[styles.input, { fontFamily: Fonts.mono }]}
                placeholder="v2.0"
                placeholderTextColor={Colors.inkMuted}
                value={commitLabel}
                onChangeText={setCommitLabel}
              />
            </View>
            <View style={{ width: 90 }}>
              <Text style={styles.label}>Servings</Text>
              <TextInput
                style={[styles.input, { fontFamily: Fonts.mono }]}
                keyboardType="decimal-pad"
                value={editServings}
                onChangeText={setEditServings}
              />
            </View>
          </View>

          <Text style={styles.label}>Add Ingredient</Text>
          <TextInput
            style={styles.input}
            placeholder="Search low fat paneer, hung curd, soya..."
            placeholderTextColor={Colors.inkMuted}
            value={ingQuery}
            onChangeText={setIngQuery}
          />
          <View style={styles.chipWrap}>
            {ingOptions.slice(0, 6).map((ing) => (
              <Pressable
                key={ing.id}
                style={styles.smallChip}
                onPress={() => {
                  setEditItems((prev) => [
                    ...prev,
                    { ingredient_id: ing.id, display_name: ing.name, quantity: 100, unit: "g" },
                  ]);
                  setIngQuery("");
                }}
              >
                <Text style={styles.smallChipText}>+ {ing.name}</Text>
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
                <Text style={{ color: Colors.crimson, fontWeight: "700", paddingHorizontal: 4 }}>
                  ×
                </Text>
              </Pressable>
            </View>
          ))}

          <Text style={styles.label}>Method Steps</Text>
          <TextInput
            style={[styles.input, { minHeight: 90 }]}
            multiline
            textAlignVertical="top"
            value={editSteps}
            onChangeText={setEditSteps}
          />

          <Pressable style={[styles.primaryBtn, { marginTop: 12, paddingVertical: 13 }]} onPress={handleCommit}>
            <Text style={styles.primaryBtnText}>Commit Version &amp; View Diff</Text>
          </Pressable>
        </View>
      ) : null}

      {/* TAB 3: GIT DIFF */}
      {tab === "diff" ? (
        <View style={{ gap: 12 }}>
          <View style={styles.card}>
            <Text style={styles.label}>Compare From → To</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 6 }}>
              {versions.map((v) => (
                <Pressable
                  key={`from-${v.id}`}
                  style={[styles.verPill, diffFromId === v.id && styles.verPillActive]}
                  onPress={() => setDiffFromId(v.id)}
                >
                  <Text style={styles.verPillText}>from {v.version_label}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 6 }}>
              {versions.map((v) => (
                <Pressable
                  key={`to-${v.id}`}
                  style={[styles.verPill, diffToId === v.id && styles.verPillActive]}
                  onPress={() => setDiffToId(v.id)}
                >
                  <Text style={styles.verPillText}>to {v.version_label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>

          {diffResult ? (
            <>
              <View style={styles.impactGrid}>
                {[
                  { label: "KCAL", d: diffResult.per_serving_impact.kcal, goodDown: true, unit: "" },
                  { label: "PROTEIN", d: diffResult.per_serving_impact.protein_g, goodDown: false, unit: "g" },
                  { label: "FAT", d: diffResult.per_serving_impact.fat_g, goodDown: true, unit: "g" },
                  { label: "COST", d: diffResult.per_serving_impact.cost_inr, goodDown: true, unit: "₹" },
                ].map((m) => {
                  const improved = m.goodDown ? m.d.delta <= 0 : m.d.delta >= 0;
                  const sign = m.d.delta > 0 ? "+" : "";
                  return (
                    <View key={m.label} style={styles.impactCard}>
                      <Text style={styles.metricLabel}>{m.label}</Text>
                      <Text style={styles.impactRange}>
                        {m.d.from} → {m.d.to}
                      </Text>
                      <Text
                        style={[
                          styles.impactDelta,
                          { color: improved ? Colors.herb : Colors.crimson },
                        ]}
                      >
                        {sign}
                        {m.d.delta}
                        {m.unit} ({sign}
                        {m.d.percent_change}%)
                      </Text>
                    </View>
                  );
                })}
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Ingredient Diff</Text>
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
                        ? "- "
                        : ing.status === "modified"
                        ? "~ "
                        : "  "}
                      {ing.display_name}
                    </Text>
                    <Text style={styles.diffGrams}>
                      {ing.status === "modified"
                        ? `${ing.from_grams}g → ${ing.to_grams}g`
                        : `${ing.delta_grams > 0 ? "+" : ""}${ing.delta_grams}g`}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.parchment },
  content: { padding: 16, paddingBottom: 42 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  branchRow: { gap: 8, paddingBottom: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  chipActive: { backgroundColor: Colors.ink, borderColor: Colors.ink },
  chipText: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "600", color: Colors.inkSecondary },
  chipTextActive: { color: Colors.white },
  forkRow: { flexDirection: "row", gap: 8, marginTop: 8, alignItems: "center" },
  verPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: Colors.subtle,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
  },
  verPillActive: { borderColor: Colors.terracotta, backgroundColor: Colors.terracottaSoft },
  verPillText: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.ink },
  macroCard: {
    marginTop: 12,
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 14,
    gap: 12,
  },
  macroGrid: { flexDirection: "row", justifyContent: "space-between" },
  macroCell: { alignItems: "flex-start" },
  metricLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 0.5, color: Colors.inkMuted },
  macroNum: { fontFamily: Fonts.mono, fontSize: 18, fontWeight: "700", color: Colors.ink, marginTop: 2 },
  macroSubNum: { fontFamily: Fonts.mono, fontSize: 13, fontWeight: "700", color: Colors.inkSecondary, marginTop: 6 },
  logBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: Colors.borderSoft,
    paddingTop: 10,
  },
  slotBtn: {
    paddingHorizontal: 7,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: Colors.subtle,
  },
  slotActive: { backgroundColor: Colors.ink },
  slotText: { fontSize: 11, fontWeight: "700", color: Colors.inkSecondary },
  srvInput: {
    width: 42,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 8,
    paddingVertical: 5,
    textAlign: "center",
    fontFamily: Fonts.mono,
    fontSize: 13,
    backgroundColor: Colors.parchment,
  },
  herbBtn: {
    marginLeft: "auto",
    backgroundColor: Colors.herb,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  primaryBtn: {
    backgroundColor: Colors.terracotta,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
  },
  primaryBtnText: { color: Colors.white, fontWeight: "700", fontSize: 13 },
  secondaryBtn: {
    backgroundColor: Colors.subtle,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: "center",
  },
  secondaryBtnText: { color: Colors.ink, fontWeight: "700", fontSize: 13 },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 12,
    padding: 4,
    marginVertical: 14,
  },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: "center" },
  segmentActive: { backgroundColor: Colors.surface },
  segmentText: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  segmentTextActive: { color: Colors.terracotta },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 14,
    gap: 8,
  },
  cardTitleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardTitle: { fontFamily: Fonts.serif, fontSize: 18, fontWeight: "700", color: Colors.ink },
  scaleChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: Colors.subtle,
  },
  scaleText: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.ink },
  ingLine: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderSoft,
  },
  ingTitle: { fontSize: 14, fontWeight: "600", color: Colors.ink },
  reviewTag: { fontSize: 10, fontWeight: "700", color: Colors.saffron, textTransform: "uppercase" },
  ingQty: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.inkSecondary },
  stepRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  stepBubble: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.subtle,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNum: { fontFamily: Fonts.mono, fontSize: 11, fontWeight: "700", color: Colors.ink },
  stepText: { flex: 1, fontSize: 14, color: Colors.ink, lineHeight: 20 },
  input: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
    color: Colors.ink,
  },
  label: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary, marginTop: 4 },
  noteCard: { backgroundColor: Colors.subtle, padding: 10, borderRadius: 10, marginTop: 6 },
  noteRating: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.saffron },
  noteBody: { fontSize: 13, color: Colors.ink, marginTop: 2 },
  previewBanner: { backgroundColor: Colors.herbSoft, padding: 10, borderRadius: 10 },
  previewText: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.herb },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  smallChip: {
    backgroundColor: Colors.subtle,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  smallChipText: { fontSize: 12, fontWeight: "600", color: Colors.ink },
  editIngRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  editIngName: { flex: 1, fontSize: 13, fontWeight: "600", color: Colors.ink },
  tinyInput: {
    width: 56,
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    borderRadius: 8,
    paddingVertical: 5,
    textAlign: "center",
    fontFamily: Fonts.mono,
    fontSize: 12,
  },
  impactGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  impactCard: {
    width: "48%",
    backgroundColor: Colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 12,
  },
  impactRange: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.inkMuted, marginTop: 3 },
  impactDelta: { fontFamily: Fonts.mono, fontSize: 14, fontWeight: "700", marginTop: 2 },
  diffRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
  },
  diffAdded: { backgroundColor: Colors.herbSoft },
  diffRemoved: { backgroundColor: Colors.crimsonSoft },
  diffModified: { backgroundColor: Colors.saffronSoft },
  diffUnchanged: { backgroundColor: Colors.subtle },
  diffName: { fontSize: 13, fontWeight: "600", color: Colors.ink, flex: 1 },
  diffGrams: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.inkSecondary },
});
