import { Platform, type ViewStyle } from "react-native";

export const Colors = {
  // Stitch Editorial Forest & Crisp Warm Stone Palette
  bg: "#F8F9F7",
  parchment: "#F8F9F7",
  surface: "#FFFFFF",
  subtle: "#F1F3F0",
  borderSoft: "#E8ECE9",
  borderStrong: "#D6DDD8",

  ink: "#161E1A",
  inkSecondary: "#5A655F",
  inkMuted: "#86918B",

  // Primary Botanical Forest Green
  primary: "#13523B",
  primaryDark: "#0E3F2D",
  primarySoft: "#EBF3EE",

  // Legacy aliases mapped cleanly to Stitch tokens
  terracotta: "#13523B",
  terracottaSoft: "#EBF3EE",
  herb: "#13523B",
  herbSoft: "#EBF3EE",

  // Warm Peach / Amber accents (Fits Today chip, Testing badge, Carbs/Fat bars)
  peachSoft: "#FBF0E4",
  peachInk: "#B86B25",
  saffron: "#C98225",
  saffronSoft: "#FBF2E3",

  // Macro progress bar accents
  proteinBar: "#1B7A53",
  carbsBar: "#D98A2B",
  fatBar: "#C96A4B",

  crimson: "#C63B32",
  crimsonSoft: "#FCECEB",

  white: "#FFFFFF",
} as const;

export const Fonts = {
  // Clean modern editorial sans-serif matching Google Stitch
  sans: Platform.select({ ios: "System", android: "sans-serif", default: "system-ui" }),
  serif: Platform.select({ ios: "System", android: "sans-serif-medium", default: "system-ui" }),
  mono: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
} as const;

export const CardShadow: ViewStyle = Platform.select({
  ios: {
    shadowColor: "#161E1A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.045,
    shadowRadius: 8,
  },
  android: {
    elevation: 1.5,
  },
  default: {},
}) as ViewStyle;
