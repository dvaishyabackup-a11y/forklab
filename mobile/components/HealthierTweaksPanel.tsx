import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/lib/api";
import type {
  Branch,
  IngredientInput,
  RecipeStep,
  RecipeVersion,
  SwapOption,
  TweakProposal,
} from "@/lib/types";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

type Goal = "balanced" | "higher_protein" | "lower_calorie";

interface Props {
  dishId: string;
  version: RecipeVersion;
  existingBranches: Branch[];
  onSavedNewVersion: (branchId: string, newVersionId: string) => Promise<void>;
  onCustomizeInEditor: (
    ingredients: IngredientInput[],
    steps: RecipeStep[],
    commitMessage: string
  ) => void;
}

const GOALS: { key: Goal; label: string }[] = [
  { key: "balanced", label: "Balanced" },
  { key: "higher_protein", label: "High Protein" },
  { key: "lower_calorie", label: "Lower Cal" },
];

export function HealthierTweaksPanel({
  dishId,
  version,
  existingBranches,
  onSavedNewVersion,
  onCustomizeInEditor,
}: Props) {
  const [goal, setGoal] = useState<Goal>("balanced");
  const [proposal, setProposal] = useState<TweakProposal | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Record<number, string>>({});
  const [branchName, setBranchName] = useState("healthier");

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .suggestTweaks(version.id, goal)
      .then((res) => {
        if (!active) return;
        setProposal(res);
        const defaults: Record<number, string> = {};
        for (const sug of res.suggestions || []) {
          if (sug.options.length > 0) {
            defaults[sug.source_sort_order] = sug.options[0].id;
          }
        }
        setSelectedMap(defaults);

        const existingNames = new Set(existingBranches.map((b) => b.name.toLowerCase()));
        let candidate = res.suggested_branch_name || "healthier";
        let suffix = 2;
        while (existingNames.has(candidate.toLowerCase())) {
          candidate = `${res.suggested_branch_name}-${suffix}`;
          suffix++;
        }
        setBranchName(candidate);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [version.id, goal, existingBranches]);

  const selectedOptions = useMemo(() => {
    if (!proposal) return [] as Array<{ sortOrder: number; original: string; option: SwapOption }>;
    const list: Array<{ sortOrder: number; original: string; option: SwapOption }> = [];
    for (const sug of proposal.suggestions || []) {
      const chosenId = selectedMap[sug.source_sort_order];
      if (!chosenId) continue;
      const opt = sug.options.find((o) => o.id === chosenId);
      if (opt) {
        list.push({ sortOrder: sug.source_sort_order, original: sug.original_display_name, option: opt });
      }
    }
    return list;
  }, [proposal, selectedMap]);

  const combinedDelta = useMemo(() => {
    return selectedOptions.reduce(
      (acc, item) => ({
        kcal: acc.kcal + item.option.delta_kcal_per_serving,
        protein: acc.protein + item.option.delta_protein_per_serving,
        fat: acc.fat + item.option.delta_fat_per_serving,
      }),
      { kcal: 0, protein: 0, fat: 0 }
    );
  }, [selectedOptions]);

  function buildTweakedRecipe(): {
    ingredients: IngredientInput[];
    steps: RecipeStep[];
    commitMessage: string;
  } {
    const byOrder = new Map<number, SwapOption>();
    for (const s of selectedOptions) {
      byOrder.set(s.sortOrder, s.option);
    }

    const nextIngredients: IngredientInput[] = [];
    for (const vi of version.ingredients || []) {
      const swap = byOrder.get(vi.sort_order);
      if (!swap) {
        nextIngredients.push({
          ingredient_id: vi.ingredient_id,
          display_name: vi.display_name,
          quantity: vi.quantity,
          unit: vi.unit,
        });
      } else {
        for (const rep of swap.replacements) {
          nextIngredients.push({
            ingredient_id: rep.ingredient_id,
            display_name: rep.display_name,
            quantity: rep.quantity,
            unit: rep.unit,
          });
        }
      }
    }

    const nextSteps: RecipeStep[] = (version.steps || []).map((st) => ({ ...st }));
    for (const sel of selectedOptions) {
      if (sel.option.technique_tip) {
        nextSteps.push({
          order: nextSteps.length + 1,
          instruction: `${sel.option.label}: ${sel.option.technique_tip}`,
        });
      }
    }

    const summaryParts = selectedOptions.map((s) => s.option.label);
    const commitMessage =
      summaryParts.length > 0
        ? `Swaps: ${summaryParts.join(" + ")}`
        : "Healthier variation";

    return { ingredients: nextIngredients, steps: nextSteps, commitMessage };
  }

  async function handleForkAndSave() {
    if (selectedOptions.length === 0) {
      Alert.alert("Pick a swap", "Select at least one swap below.");
      return;
    }
    const cleanBranch = branchName.trim().toLowerCase() || "healthier";
    setSaving(true);
    try {
      const { ingredients, steps, commitMessage } = buildTweakedRecipe();
      const existing = existingBranches.find((b) => b.name.toLowerCase() === cleanBranch);
      const targetBranch = existing
        ? existing
        : await api.createBranch(dishId, cleanBranch, version.id);

      const created = await api.createVersion(dishId, {
        branch_id: targetBranch.id,
        commit_message: commitMessage,
        servings: version.servings,
        steps,
        ingredients,
      });

      await onSavedNewVersion(targetBranch.id, created.id);
    } catch (err) {
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to save variation");
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      {/* Goal Selector */}
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.cardTitle}>Healthier Swaps</Text>
          {proposal ? (
            <Text style={styles.sourceTag}>
              {proposal.source === "gemini" ? "Gemini AI" : "Smart Chef"}
            </Text>
          ) : null}
        </View>

        <View style={styles.goalRow}>
          {GOALS.map((g) => (
            <Pressable
              key={g.key}
              style={[styles.goalChip, goal === g.key && styles.goalChipActive]}
              onPress={() => setGoal(g.key)}
            >
              <Text style={[styles.goalText, goal === g.key && styles.goalTextActive]}>
                {g.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={Colors.terracotta} />
        </View>
      ) : !proposal || proposal.suggestions.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.emptyText}>Already lean — no swaps needed.</Text>
        </View>
      ) : (
        <>
          {/* Live Combined Impact (Macros Only) */}
          <View style={styles.impactBanner}>
            <Text style={styles.impactTitle}>
              After {selectedOptions.length} swap{selectedOptions.length === 1 ? "" : "s"}
            </Text>
            <View style={styles.impactRow}>
              <View>
                <Text style={styles.metricLabel}>CALORIES</Text>
                <Text style={styles.impactVal}>
                  {Math.round(version.per_serving_macros.kcal + combinedDelta.kcal)}{" "}
                  <Text
                    style={{
                      color: combinedDelta.kcal <= 0 ? Colors.herb : Colors.crimson,
                      fontSize: 12,
                    }}
                  >
                    ({combinedDelta.kcal > 0 ? "+" : ""}
                    {Math.round(combinedDelta.kcal)})
                  </Text>
                </Text>
              </View>
              <View>
                <Text style={styles.metricLabel}>PROTEIN</Text>
                <Text style={[styles.impactVal, { color: Colors.herb }]}>
                  {(version.per_serving_macros.protein_g + combinedDelta.protein).toFixed(1)}g{" "}
                  <Text style={{ fontSize: 12 }}>
                    ({combinedDelta.protein >= 0 ? "+" : ""}
                    {combinedDelta.protein.toFixed(1)}g)
                  </Text>
                </Text>
              </View>
              <View>
                <Text style={styles.metricLabel}>FAT</Text>
                <Text style={styles.impactVal}>
                  {Math.max(0, version.per_serving_macros.fat_g + combinedDelta.fat).toFixed(1)}g
                </Text>
              </View>
            </View>
          </View>

          {/* Selectable Swaps */}
          {proposal.suggestions.map((sug) => {
            const chosenId = selectedMap[sug.source_sort_order] || "";
            return (
              <View key={sug.source_sort_order} style={styles.card}>
                <Text style={styles.origTitle}>
                  {sug.original_display_name}{" "}
                  <Text style={styles.origMeta}>
                    {sug.original_quantity} {sug.original_unit}
                  </Text>
                </Text>

                <Pressable
                  style={[styles.optionBox, chosenId === "" && styles.optionSelectedNeutral]}
                  onPress={() =>
                    setSelectedMap((prev) => ({ ...prev, [sug.source_sort_order]: "" }))
                  }
                >
                  <Ionicons
                    name={chosenId === "" ? "radio-button-on" : "radio-button-off"}
                    size={18}
                    color={chosenId === "" ? Colors.ink : Colors.inkMuted}
                  />
                  <Text style={styles.optionLabel}>Keep Original</Text>
                </Pressable>

                {sug.options.map((opt) => {
                  const selected = chosenId === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      style={[styles.optionBox, selected && styles.optionSelected]}
                      onPress={() =>
                        setSelectedMap((prev) => ({
                          ...prev,
                          [sug.source_sort_order]: opt.id,
                        }))
                      }
                    >
                      <Ionicons
                        name={selected ? "checkmark-circle" : "radio-button-off"}
                        size={19}
                        color={selected ? Colors.herb : Colors.inkMuted}
                        style={{ marginTop: 1 }}
                      />
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={styles.optionLabel}>{opt.label}</Text>
                        <Text style={styles.repText}>
                          {opt.replacements
                            .map((r) => `${r.quantity}${r.unit} ${r.display_name}`)
                            .join(" + ")}
                        </Text>
                        <Text style={styles.deltaLine}>
                          {opt.delta_kcal_per_serving > 0 ? "+" : ""}
                          {Math.round(opt.delta_kcal_per_serving)} kcal ·{" "}
                          {opt.delta_protein_per_serving >= 0 ? "+" : ""}
                          {opt.delta_protein_per_serving.toFixed(1)}g P ·{" "}
                          {opt.delta_fat_per_serving > 0 ? "+" : ""}
                          {opt.delta_fat_per_serving.toFixed(1)}g F
                        </Text>
                        {opt.technique_tip ? (
                          <Text style={styles.tipText}>{opt.technique_tip}</Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            );
          })}

          {/* Save Selected Swaps */}
          <View style={styles.card}>
            <Text style={styles.metricLabel}>VARIATION NAME</Text>
            <TextInput
              style={styles.input}
              value={branchName}
              onChangeText={setBranchName}
              autoCapitalize="none"
              placeholder="healthier"
              placeholderTextColor={Colors.inkMuted}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable
                style={[styles.herbBtn, { flex: 1 }, saving && { opacity: 0.6 }]}
                onPress={handleForkAndSave}
                disabled={saving}
              >
                <Text style={styles.btnText}>
                  {saving ? "Saving..." : "Save as New Version"}
                </Text>
              </Pressable>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => {
                  const { ingredients, steps, commitMessage } = buildTweakedRecipe();
                  onCustomizeInEditor(ingredients, steps, commitMessage);
                }}
              >
                <Text style={styles.secondaryBtnText}>Edit</Text>
              </Pressable>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 16,
    gap: 10,
    ...CardShadow,
  },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardTitle: { fontFamily: Fonts.serif, fontSize: 18, fontWeight: "700", color: Colors.ink },
  sourceTag: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.herb,
    backgroundColor: Colors.herbSoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  emptyText: { fontSize: 14, color: Colors.inkSecondary },
  goalRow: { flexDirection: "row", gap: 8 },
  goalChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: Colors.subtle,
    alignItems: "center",
  },
  goalChipActive: { backgroundColor: Colors.ink },
  goalText: { fontSize: 12, fontWeight: "700", color: Colors.inkSecondary },
  goalTextActive: { color: Colors.white },
  center: { padding: 24, alignItems: "center" },
  impactBanner: {
    backgroundColor: Colors.herbSoft,
    borderRadius: 16,
    padding: 16,
    gap: 8,
  },
  impactTitle: { fontSize: 12, fontWeight: "700", color: Colors.herb },
  impactRow: { flexDirection: "row", justifyContent: "space-between" },
  metricLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 0.5, color: Colors.inkMuted },
  impactVal: { fontFamily: Fonts.mono, fontSize: 16, fontWeight: "700", color: Colors.ink },
  origTitle: { fontSize: 15, fontWeight: "700", color: Colors.ink },
  origMeta: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "400", color: Colors.inkMuted },
  optionBox: {
    flexDirection: "row",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    backgroundColor: Colors.parchment,
    alignItems: "flex-start",
  },
  optionSelected: {
    borderColor: Colors.herb,
    backgroundColor: Colors.herbSoft,
  },
  optionSelectedNeutral: {
    borderColor: Colors.ink,
    backgroundColor: Colors.subtle,
  },
  optionLabel: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  repText: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.inkSecondary },
  deltaLine: { fontFamily: Fonts.mono, fontSize: 12, fontWeight: "700", color: Colors.herb },
  tipText: { fontSize: 12, color: Colors.inkSecondary, lineHeight: 17 },
  input: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
    color: Colors.ink,
  },
  herbBtn: {
    backgroundColor: Colors.herb,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  btnText: { color: Colors.white, fontWeight: "700", fontSize: 14 },
  secondaryBtn: {
    backgroundColor: Colors.subtle,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  secondaryBtnText: { color: Colors.ink, fontWeight: "700", fontSize: 14 },
});
