import { Platform } from "react-native";

export const Colors = {
  parchment: "#FAF6F0",
  surface: "#FFFDF9",
  subtle: "#F3ECE1",
  borderSoft: "#E6DCCD",
  borderStrong: "#D3C4AE",

  ink: "#1F1915",
  inkSecondary: "#5C5046",
  inkMuted: "#8A7B6E",

  terracotta: "#C84B31",
  terracottaSoft: "#F9EBE7",

  herb: "#2D6A4F",
  herbSoft: "#E6F2EC",

  saffron: "#B77414",
  saffronSoft: "#FBF3E4",

  crimson: "#B83B3B",
  crimsonSoft: "#FBEAEB",

  white: "#FFFFFF",
} as const;

export const Fonts = {
  serif: Platform.select({ ios: "Georgia", android: "serif", default: "Georgia" }),
  mono: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
} as const;
