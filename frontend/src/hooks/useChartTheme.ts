import { useComputedColorScheme } from "@mantine/core";
import { useMemo } from "react";
import { useAppearance } from "../lib/appearance";
import { mix, THEMES } from "../theme";

/**
 * Chart colours for the current colour scheme. The accent is the only saturated colour; it was
 * checked against both surfaces with the palette validator (lightness band, chroma, ≥3:1
 * contrast). Gridlines and axes sit one step off the surface so the data stays loudest. The
 * surface is the card a chart sits on, which rings and gaps between marks are drawn in.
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
  // Three ordered steps of the accent's hue, from least to most (e.g. easy, moderate, hard),
  // checked with the palette validator's ordinal mode: the light end clears 2:1.
  ordinal: ["#86b6ef", "#2a78d6", "#104281"],
  // Up to three series told apart by hue, always in this order; checked all-pairs with the
  // palette validator. The aqua is under 3:1 on white, so charts using it offer a table too.
  categorical: ["#2a78d6", "#eb6834", "#1baf7a"],
};

const DARK: typeof LIGHT = {
  surface: "#2e2e2e",
  accent: "#3987e5",
  context: "#898781",
  grid: "#3a3a3a",
  axis: "#4c4c4c",
  textPrimary: "#ffffff",
  textSecondary: "#c3c2b7",
  textMuted: "#898781",
  tooltip: "#2e2e2e",
  tooltipBorder: "rgba(255, 255, 255, 0.10)",
  ordinal: ["#256abf", "#5598e7", "#9ec5f4"],
  categorical: ["#3987e5", "#d95926", "#199e70"],
};

export type ChartTheme = typeof LIGHT;

/** The chart colours, on the cards and in the greys of the theme in use. */
export function useChartTheme(): ChartTheme {
  const dark = useComputedColorScheme("light") === "dark";
  const { theme } = useAppearance();
  return useMemo(() => {
    const t = dark ? THEMES[theme].dark : THEMES[theme].light;
    return {
      ...(dark ? DARK : LIGHT),
      surface: t.surface,
      grid: mix(t.border, t.surface, 0.2),
      axis: mix(t.border, t.muted, 0.3),
      textPrimary: t.heading,
      textSecondary: t.muted,
      tooltip: t.surface,
    };
  }, [dark, theme]);
}
