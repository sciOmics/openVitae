/**
 * Strength-set values: converting between what a person types (pounds, "1:30") and what the API
 * stores (kilograms per implement, seconds), and describing a set in words.
 */
import type { Exercise } from "../api/client";
import { formatDuration, kgToUnit, parseDuration, roundTo, unitToKg, type MassUnit } from "./units";

/** Exercise settings that decide which values a set has. */
export type SetShape = Pick<Exercise, "load" | "counts" | "per_side">;

/** A set's values as typed. Empty inputs are "". Weight is per implement, in ``unit``. */
export type SetValues = {
  reps: number | string;
  weight: number | string;
  unit: MassUnit;
  level: string;
  duration: string;
  distance: number | string;
};

/** A set's values as the API stores them. */
export type ApiSetValues = {
  reps: number | null;
  duration_s: number | null;
  distance_m: number | null;
  load_kg: number | null;
  load_unit: MassUnit | null;
  level: string | null;
};

const blank = (value: number | string) => value === "" || value === null;

/** The unit a set's weight is shown in: as entered, else the exercise's, else the profile's. */
export function setUnit(
  stored: MassUnit | null | undefined,
  exercise: Pick<Exercise, "default_unit">,
  profileUnit: MassUnit,
): MassUnit {
  return stored ?? exercise.default_unit ?? profileUnit;
}

export function valuesFromApi(values: Partial<ApiSetValues>, unit: MassUnit): SetValues {
  return {
    reps: values.reps ?? "",
    weight: values.load_kg != null ? roundTo(kgToUnit(values.load_kg, unit), 2) : "",
    unit,
    level: values.level ?? "",
    duration: values.duration_s != null ? formatDuration(values.duration_s) : "",
    distance: values.distance_m ?? "",
  };
}

/** Only the values that apply to the exercise are kept (no stray weight on a plank). */
export function valuesToApi(values: SetValues, shape: SetShape): ApiSetValues {
  const counts = shape.counts;
  return {
    reps: counts === "reps" && !blank(values.reps) ? Number(values.reps) : null,
    duration_s: counts === "time" ? parseDuration(values.duration, "seconds") : null,
    distance_m: counts === "distance" && !blank(values.distance) ? Number(values.distance) : null,
    load_kg:
      shape.load === "weight" && !blank(values.weight)
        ? unitToKg(Number(values.weight), values.unit)
        : null,
    load_unit: shape.load === "weight" && !blank(values.weight) ? values.unit : null,
    level: shape.load === "level" && values.level.trim() ? values.level.trim() : null,
  };
}

/** Whether a set has the count it needs (reps, a time or a distance) to be saved. */
export function hasCount(values: SetValues, shape: SetShape): boolean {
  const api = valuesToApi(values, shape);
  return api.reps !== null || api.duration_s !== null || api.distance_m !== null;
}

const trim = (n: number) => String(roundTo(n, 2));

/** "12 × 55 lb each", "8/side × red band", "35 s", "40 m × 24 kg each". */
export function describeSet(
  values: ApiSetValues & { implements?: number | null },
  shape: SetShape,
): string {
  const side = shape.per_side ? "/side" : "";
  const count =
    values.reps !== null
      ? `${values.reps}${side}`
      : values.duration_s !== null
        ? `${formatDuration(values.duration_s)}${side}`
        : values.distance_m !== null
          ? `${trim(values.distance_m)} m`
          : "";
  let load = "";
  if (values.load_kg !== null && values.load_unit) {
    const weight = `${trim(kgToUnit(values.load_kg, values.load_unit))} ${values.load_unit}`;
    load = (values.implements ?? 1) > 1 ? `${weight} each` : weight;
  } else if (values.level) {
    load = values.level;
  }
  return [count, load].filter(Boolean).join(" × ");
}

/**
 * A set in as few characters as a narrow column allows, with the weight in ``unit`` and no unit
 * named (the column says it): "30 × 10", "#8 × 12", "0:45", "12/side".
 */
export function compactSet(values: ApiSetValues, shape: SetShape, unit: MassUnit): string {
  const side = shape.per_side ? "/side" : "";
  const count =
    values.reps !== null
      ? `${values.reps}${side}`
      : values.duration_s !== null
        ? `${formatDuration(values.duration_s)}${side}`
        : values.distance_m !== null
          ? `${trim(values.distance_m)} m`
          : "";
  const load =
    values.load_kg !== null ? trim(kgToUnit(values.load_kg, unit)) : (values.level ?? "");
  return [load, count].filter(Boolean).join(" × ");
}
