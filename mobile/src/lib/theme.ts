import { useColorScheme } from "react-native";

// One palette: neutral zinc greys plus a single rose accent used only for attention and interaction.
const light = {
  bg: "#F7F7F8",
  surface: "#FFFFFF",
  sunken: "#EEEEF0",
  ink: "#141416",
  muted: "#6B6B74",
  faint: "#A3A3AD",
  line: "#E3E3E7",
  track: "#DADADF",
  liquidBack: "#5A5A63",
  accent: "#D61F5B",
  accentSoft: "#FBE4EC",
  onAccent: "#FFFFFF",
  onInk: "#F7F7F8",
};

const dark: typeof light = {
  bg: "#0E0E10",
  surface: "#18181B",
  sunken: "#222226",
  ink: "#F2F2F4",
  muted: "#A1A1AA",
  faint: "#6B6B74",
  line: "#2A2A2F",
  track: "#3A3A41",
  liquidBack: "#9C9CA5",
  accent: "#F0457E",
  accentSoft: "#3A1424",
  onAccent: "#FFFFFF",
  onInk: "#0E0E10",
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
}

export const font = {
  regular: "Geist_400Regular",
  medium: "Geist_500Medium",
  semibold: "Geist_600SemiBold",
  bold: "Geist_700Bold",
};

// Shape rule: panels 20, inputs 14, every button and chip is a full pill.
export const radius = { panel: 20, input: 14, pill: 999 };

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
