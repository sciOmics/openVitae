import { useComputedColorScheme } from "@mantine/core";

/**
 * Chart colours for the current colour scheme. The accent is the only saturated colour; it was
 * checked against both surfaces with the palette validator (lightness band, chroma, ≥3:1
 * contrast). Gridlines and axes sit one step off the surface so the data stays loudest.
 */
const LIGHT = {
  surface: "#ffffff",
  accent: "#2a78d6",
  context: "#898781", // readings behind the trend line
  grid: "#e1e0d9",
  axis: "#c3c2b7",
  textPrimary: "#0b0b0b",
  textSecondary: "#52514e",
  textMuted: "#898781",
  tooltip: "#ffffff",
  tooltipBorder: "rgba(11, 11, 11, 0.10)",
};

const DARK: typeof LIGHT = {
  surface: "#242424",
  accent: "#3987e5",
  context: "#898781",
  grid: "#333333",
  axis: "#424242",
  textPrimary: "#ffffff",
  textSecondary: "#c3c2b7",
  textMuted: "#898781",
  tooltip: "#2e2e2e",
  tooltipBorder: "rgba(255, 255, 255, 0.10)",
};

export type ChartTheme = typeof LIGHT;

export function useChartTheme(): ChartTheme {
  return useComputedColorScheme("light") === "dark" ? DARK : LIGHT;
}
