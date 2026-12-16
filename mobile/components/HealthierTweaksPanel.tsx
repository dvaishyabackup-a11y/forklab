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
import { api } from "@/lib/api";
import type {
  Branch,
  IngredientInput,
  RecipeStep,
  RecipeVersion,
  SwapOption,
  TweakProposal,
} from "@/lib/types";
import { Colors, Fonts } from "@/constants/theme";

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
  // Map of source_sort_order -> selected SwapOption.id (or "" for Keep Original)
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
        // Default to pre-selecting the first suggested alternative for each tweakable ingredient
        const defaults: Record<number, string> = {};
        for (const sug of res.suggestions || []) {
          if (sug.options.length > 0) {
            defaults[sug.source_sort_order] = sug.options[0].id;
          }
        }
        setSelectedMap(defaults);

        // Pick a unique suggested branch name if one already exists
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
        cost: acc.cost + item.option.delta_cost_per_serving_inr,
      }),
      { kcal: 0, protein: 0, fat: 0, cost: 0 }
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
          instruction: `[Swap Tip · ${sel.option.label}] ${sel.option.technique_tip}`,
        });
      }
    }

    const summaryParts = selectedOptions.map((s) => `${s.option.label}`);
    const commitMessage =
      summaryParts.length > 0
        ? `Healthier swaps: ${summaryParts.join(" + ")}`
        : "Healthier recipe variation";

    return { ingredients: nextIngredients, steps: nextSteps, commitMessage };
  }

  async function handleForkAndSave() {
    if (selectedOptions.length === 0) {
      Alert.alert("Select at least one swap", "Pick one or more alternatives below first.");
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
      Alert.alert("Error", err instanceof Error ? err.message : "Failed to save healthier branch");
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      {/* Goal Selector */}
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.cardTitle}>Healthier Swaps</Text>
          {proposal ? (
            <Text style={styles.sourceTag}>
              {proposal.source === "gemini" ? "Gemini Chef" : "Culinary Engine"}
            </Text>
          ) : null}
        </View>
        <Text style={styles.helper}>
          Pick which alternatives you want to apply — macros &amp; ₹ cost update live.
        </Text>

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
          <Text style={styles.helper}>
            This version is already super lean! No obvious heavy swaps detected in{" "}
            {version.version_label}.
          </Text>
        </View>
      ) : (
        <>
          {/* Live Combined Selection Impact */}
          <View style={styles.impactBanner}>
            <Text style={styles.impactTitle}>
              Selected Impact ({selectedOptions.length} of {proposal.suggestions.length} swaps)
            </Text>
            <View style={styles.impactRow}>
              <View>
                <Text style={styles.metricLabel}>KCAL / SRV</Text>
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
                <Text style={styles.metricLabel}>COST</Text>
                <Text style={styles.impactVal}>
                  ₹{Math.max(0, Math.round(version.cost_per_serving_inr + combinedDelta.cost))}
                </Text>
              </View>
            </View>
          </View>

          {/* Per-Ingredient Selectable Cards */}
          {proposal.suggestions.map((sug) => {
            const chosenId = selectedMap[sug.source_sort_order] || "";
            return (
              <View key={sug.source_sort_order} style={styles.card}>
                <Text style={styles.origTitle}>
                  {sug.original_display_name}{" "}
                  <Text style={styles.origMeta}>
                    ({sug.original_quantity} {sug.original_unit})
                  </Text>
                </Text>

                {/* Keep Original Option */}
                <Pressable
                  style={[styles.optionBox, chosenId === "" && styles.optionSelectedNeutral]}
                  onPress={() =>
                    setSelectedMap((prev) => ({ ...prev, [sug.source_sort_order]: "" }))
                  }
                >
                  <Text style={styles.radio}>{chosenId === "" ? "●" : "○"}</Text>
                  <Text style={styles.optionLabel}>Keep Original</Text>
                </Pressable>

                {/* Healthier Alternatives */}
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
                      <Text style={[styles.radio, selected && { color: Colors.herb }]}>
                        {selected ? "●" : "○"}
                      </Text>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={styles.optionLabel}>{opt.label}</Text>
                        <Text style={styles.repText}>
                          {opt.replacements
                            .map((r) => `${r.quantity}${r.unit} ${r.display_name}`)
                            .join("  +  ")}
                        </Text>
                        <Text style={styles.deltaLine}>
                          {opt.delta_kcal_per_serving > 0 ? "+" : ""}
                          {Math.round(opt.delta_kcal_per_serving)} kcal ·{" "}
                          {opt.delta_protein_per_serving >= 0 ? "+" : ""}
                          {opt.delta_protein_per_serving.toFixed(1)}g P ·{" "}
                          {opt.delta_fat_per_serving > 0 ? "+" : ""}
                          {opt.delta_fat_per_serving.toFixed(1)}g F ·{" "}
                          {opt.delta_cost_per_serving_inr >= 0 ? "+" : "-"}₹
                          {Math.abs(Math.round(opt.delta_cost_per_serving_inr))}
                        </Text>
                        <Text style={styles.tipText}>Chef tip: {opt.technique_tip}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            );
          })}

          {/* Save Selected Swaps as New Branch */}
          <View style={styles.card}>
            <Text style={styles.metricLabel}>SAVE AS BRANCH NAME</Text>
            <TextInput
              style={styles.input}
              value={branchName}
              onChangeText={setBranchName}
              autoCapitalize="none"
              placeholder="healthier / high-protein"
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                style={[styles.herbBtn, { flex: 1 }, saving && { opacity: 0.6 }]}
                onPress={handleForkAndSave}
                disabled={saving}
              >
                <Text style={styles.btnText}>
                  {saving ? "Saving Branch..." : "Fork & Save Selected"}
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
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 14,
    gap: 8,
  },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardTitle: { fontFamily: Fonts.serif, fontSize: 18, fontWeight: "700", color: Colors.ink },
  sourceTag: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: "700",
    color: Colors.herb,
    backgroundColor: Colors.herbSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  helper: { fontSize: 13, color: Colors.inkSecondary, lineHeight: 19 },
  goalRow: { flexDirection: "row", gap: 8, marginTop: 4 },
  goalChip: {
    flex: 1,
    paddingVertical: 8,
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
    borderRadius: 14,
    padding: 14,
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
    padding: 11,
    borderRadius: 12,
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
  radio: { fontSize: 15, color: Colors.inkMuted, marginTop: 1 },
  optionLabel: { fontSize: 14, fontWeight: "700", color: Colors.ink },
  repText: { fontFamily: Fonts.mono, fontSize: 12, color: Colors.inkSecondary },
  deltaLine: { fontFamily: Fonts.mono, fontSize: 11, fontWeight: "700", color: Colors.herb },
  tipText: { fontSize: 12, color: Colors.inkSecondary, lineHeight: 17 },
  input: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: Fonts.mono,
    fontSize: 13,
    color: Colors.ink,
  },
  herbBtn: {
    backgroundColor: Colors.herb,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  btnText: { color: Colors.white, fontWeight: "700", fontSize: 13 },
  secondaryBtn: {
    backgroundColor: Colors.subtle,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  secondaryBtnText: { color: Colors.ink, fontWeight: "700", fontSize: 13 },
});
