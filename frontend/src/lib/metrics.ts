import { kgToUnit, unitToKg, type MassUnit } from "./units";

const CM_PER_INCH = 2.54;

/** How one metric is shown and typed: its unit label, precision and conversions from SI. */
export type MetricDisplay = {
  unit: string;
  decimals: number;
  toDisplay: (value: number) => number;
  fromDisplay: (value: number) => number;
};

const identity = (value: number) => value;

/** Display rules per metric. Body measurements follow the body-weight unit preference. */
export function metricDisplay(metric: string, weightUnit: MassUnit): MetricDisplay {
  switch (metric) {
    case "body_weight":
      return {
        unit: weightUnit,
        decimals: 1,
        toDisplay: (kg) => kgToUnit(kg, weightUnit),
        fromDisplay: (value) => unitToKg(value, weightUnit),
      };
    case "waist":
      return weightUnit === "lb"
        ? {
            unit: "in",
            decimals: 1,
            toDisplay: (cm) => cm / CM_PER_INCH,
            fromDisplay: (inches) => inches * CM_PER_INCH,
          }
        : { unit: "cm", decimals: 1, toDisplay: identity, fromDisplay: identity };
    case "body_fat":
      return { unit: "%", decimals: 1, toDisplay: identity, fromDisplay: identity };
    case "resting_hr":
      return { unit: "bpm", decimals: 0, toDisplay: identity, fromDisplay: identity };
    case "hrv":
      return { unit: "ms", decimals: 0, toDisplay: identity, fromDisplay: identity };
    default: {
      // Other metrics (your own, and those from devices such as sleep or steps): shown in the
      // unit and precision the catalog gives them.
      const known = knownMetrics.get(metric);
      return {
        unit: known?.unit ?? "",
        decimals: known?.decimals ?? 1,
        toDisplay: identity,
        fromDisplay: identity,
      };
    }
  }
}

const knownMetrics = new Map<string, { unit: string; decimals: number }>();

/** Remember each metric's unit and precision (called whenever the metric list loads). */
export function rememberMetrics(metrics: { key: string; unit: string; decimals: number }[]): void {
  for (const metric of metrics) {
    knownMetrics.set(metric.key, { unit: metric.unit, decimals: metric.decimals });
  }
}

/** Format a value already in display units: "159.4 lb", "21.3%", "58 bpm", "82" (a score). */
export function formatDisplayValue(value: number, display: MetricDisplay): string {
  const number = value.toFixed(display.decimals);
  if (!display.unit) return number;
  return display.unit === "%" ? `${number}%` : `${number} ${display.unit}`;
}

/** Format a stored (SI) value in display units. */
export function formatMetric(value: number, display: MetricDisplay): string {
  return formatDisplayValue(display.toDisplay(value), display);
}

/** Body-mass index from weight (kg) and height (m). */
export function bmi(weightKg: number, heightM: number): number {
  return weightKg / (heightM * heightM);
}

/** Measurements by kind, for pickers and lists. */
export const METRIC_GROUPS = [
  { key: "body", label: "Body" },
  { key: "heart", label: "Heart" },
  { key: "sleep", label: "Sleep" },
  { key: "other", label: "Other" },
] as const;
