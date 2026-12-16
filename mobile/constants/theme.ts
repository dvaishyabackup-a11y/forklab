import { Platform, type ViewStyle } from "react-native";

export const Colors = {
  parchment: "#F7F4EF",
  surface: "#FFFFFF",
  subtle: "#F0EAE0",
  borderSoft: "#E7DFD3",
  borderStrong: "#D6C9B6",

  ink: "#1A1614",
  inkSecondary: "#5A4F47",
  inkMuted: "#8F8378",

  terracotta: "#C84B31",
  terracottaSoft: "#FBECE8",

  herb: "#1F6E4A",
  herbSoft: "#E6F4EC",

  saffron: "#B57114",
  saffronSoft: "#FDF3E2",

  crimson: "#C0392B",
  crimsonSoft: "#FDECEC",

  white: "#FFFFFF",
} as const;

export const Fonts = {
  serif: Platform.select({ ios: "Georgia", android: "serif", default: "Georgia" }),
  mono: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
} as const;

export const CardShadow: ViewStyle = Platform.select({
  ios: {
    shadowColor: "#1A1614",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
  },
  android: {
    elevation: 2,
  },
  default: {},
}) as ViewStyle;
