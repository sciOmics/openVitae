import type { StrengthRecord } from "../api/client";
import { formatDuration, kgToUnit, type MassUnit } from "./units";

const KIND_LABELS: Record<StrengthRecord["kind"], string> = {
  e1rm: "estimated 1RM",
  heaviest: "heaviest",
  most_reps: "most reps",
  longest_hold: "longest hold",
};

function formatValue(kind: StrengthRecord["kind"], value: number, unit: MassUnit): string {
  if (kind === "most_reps") return String(Math.round(value));
  if (kind === "longest_hold") return formatDuration(value);
  return `${Number(kgToUnit(value, unit).toFixed(1))} ${unit}`;
}

/** "Heaviest 48.5 lb (was 46.3 lb)": in the unit it was logged in, else ``fallback``. */
export function describeRecord(record: StrengthRecord, fallback: MassUnit): string {
  const unit = record.unit === "kg" || record.unit === "lb" ? record.unit : fallback;
  const label = KIND_LABELS[record.kind];
  const now = formatValue(record.kind, record.value, unit);
  const before = formatValue(record.kind, record.previous, unit);
  return `${label[0].toUpperCase()}${label.slice(1)} ${now} (was ${before})`;
}

/** Category keys from the exercise library, as headings: "push" -> "Push". */
export function categoryName(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");
}
