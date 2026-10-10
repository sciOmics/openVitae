/**
 * The chart builder's logic: what a series key means, the builder's state in the address bar,
 * display units, trailing averages, and how series share charts.
 *
 * A series key is ``measurement:<metric>`` or ``training:<measure>:<scope>``, where the scope is
 * ``all``, ``category:<key>`` or ``type:<key>``.
 */
import { addDays, todayIso } from "./dates";
import { metricDisplay } from "./metrics";
import { METRES_PER_MILE, type DistanceUnit, type MassUnit } from "./units";

export type Bucket = "day" | "week" | "month";
export type RangeKey = "91" | "182" | "365" | "730" | "all" | "custom";
export type Smoothing = 0 | 7 | 28 | 90;

export type ChartSpec = {
  series: string[];
  range: RangeKey;
  start: string | null;
  end: string | null;
  bucket: Bucket;
  smoothing: Smoothing;
};

export const MAX_SERIES = 3;

export const RANGES: { value: RangeKey; label: string }[] = [
  { value: "91", label: "3 months" },
  { value: "182", label: "6 months" },
  { value: "365", label: "1 year" },
  { value: "730", label: "2 years" },
  { value: "all", label: "All" },
  { value: "custom", label: "Dates" },
];

export const BUCKETS: { value: Bucket; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

export const SMOOTHING: { value: Smoothing; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 7, label: "7 days" },
  { value: 28, label: "28 days" },
  { value: 90, label: "90 days" },
];

export const MEASURES = [
  { value: "distance", label: "Distance" },
  { value: "duration", label: "Time" },
  { value: "load", label: "Load" },
  { value: "sessions", label: "Sessions" },
  { value: "elevation", label: "Elevation gain" },
] as const;

export const TRAINING_CATEGORIES = [
  { value: "endurance", label: "Endurance" },
  { value: "strength", label: "Strength" },
  { value: "martial_arts", label: "Martial arts" },
  { value: "mobility", label: "Mobility" },
  { value: "other", label: "Other" },
];

export const DEFAULT_SPEC: ChartSpec = {
  series: ["measurement:body_weight"],
  range: "182",
  start: null,
  end: null,
  bucket: "week",
  smoothing: 0,
};

const SERIES_PATTERN =
  /^(measurement:[a-z0-9_]+|training:(distance|duration|load|sessions|elevation):(all|category:[a-z_]+|type:[a-z0-9_]+))$/;

export function isSeriesKey(key: string): boolean {
  return SERIES_PATTERN.test(key);
}

/** The two halves a series is picked with: what ("measurement:hrv", "training:load") and,
 * for training, over what ("all", "type:run"). */
export function splitSeries(key: string): { what: string; scope: string | null } {
  if (key.startsWith("measurement:")) return { what: key, scope: null };
  const [, measure, ...scope] = key.split(":");
  return { what: `training:${measure}`, scope: scope.join(":") || "all" };
}

export function joinSeries(what: string, scope: string | null): string {
  return what.startsWith("training:") ? `${what}:${scope ?? "all"}` : what;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The builder's state from the address bar (``?s=…&s=…&range=…``), with defaults. */
export function specFromParams(params: URLSearchParams): ChartSpec {
  const series = params
    .getAll("s")
    .filter(isSeriesKey)
    .slice(0, MAX_SERIES);
  const pick = <T extends string | number>(value: string | null, options: { value: T }[], fallback: T): T =>
    options.find((o) => String(o.value) === value)?.value ?? fallback;
  const date = (value: string | null) => (value && ISO_DATE.test(value) ? value : null);
  return {
    series: series.length ? series : DEFAULT_SPEC.series,
    range: pick(params.get("range"), RANGES, DEFAULT_SPEC.range),
    start: date(params.get("from")),
    end: date(params.get("to")),
    bucket: pick(params.get("by"), BUCKETS, DEFAULT_SPEC.bucket),
    smoothing: pick(params.get("avg"), SMOOTHING, DEFAULT_SPEC.smoothing),
  };
}

export function paramsFromSpec(spec: ChartSpec): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of spec.series) params.append("s", key);
  params.set("range", spec.range);
  if (spec.range === "custom") {
    if (spec.start) params.set("from", spec.start);
    if (spec.end) params.set("to", spec.end);
  }
  params.set("by", spec.bucket);
  if (spec.smoothing) params.set("avg", String(spec.smoothing));
  return params;
}

/** The days a spec covers. "All" asks from 1970: the server starts at the first session. */
export function specDates(spec: ChartSpec, today: string = todayIso()): { start: string; end: string } {
  if (spec.range === "all") return { start: "1970-01-01", end: today };
  if (spec.range === "custom") {
    const end = spec.end ?? today;
    return { start: spec.start ?? addDays(end, -182), end };
  }
  return { start: addDays(today, -Number(spec.range)), end: today };
}

export type Display = {
  unit: string;
  decimals: number;
  toDisplay: (value: number) => number;
};

const FEET_PER_METRE = 3.28084;

/** How a series' values are shown: in the units chosen in Settings. */
export function seriesDisplay(
  key: string,
  unit: string,
  units: { distance: DistanceUnit; mass: MassUnit },
): Display {
  if (key.startsWith("measurement:")) {
    const display = metricDisplay(key.slice("measurement:".length), units.mass);
    return { unit: display.unit, decimals: display.decimals, toDisplay: display.toDisplay };
  }
  const measure = key.split(":")[1];
  switch (measure) {
    case "distance":
      return units.distance === "mi"
        ? { unit: "mi", decimals: 1, toDisplay: (m) => m / METRES_PER_MILE }
        : { unit: "km", decimals: 1, toDisplay: (m) => m / 1000 };
    case "duration":
      return { unit: "h", decimals: 1, toDisplay: (s) => s / 3600 };
    case "elevation":
      return units.distance === "mi"
        ? { unit: "ft", decimals: 0, toDisplay: (m) => m * FEET_PER_METRE }
        : { unit: "m", decimals: 0, toDisplay: (m) => m };
    default:
      return { unit, decimals: 0, toDisplay: (v) => v };
  }
}

export function formatValue(value: number, display: Display): string {
  const number = value.toLocaleString(undefined, {
    minimumFractionDigits: display.decimals,
    maximumFractionDigits: display.decimals,
  });
  if (!display.unit) return number;
  return display.unit === "%" ? `${number}%` : `${number} ${display.unit}`;
}

type Point = { date: string; value: number };

/** Each point's trailing average over ``days`` days (itself and the points before it within
 * that many days). */
export function rollingMean(points: Point[], days: number): Point[] {
  if (!days) return points;
  const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
  const span = days * 86_400_000;
  let first = 0;
  let sum = 0;
  return points.map((point, i) => {
    sum += point.value;
    while (time(point.date) - time(points[first].date) >= span) {
      sum -= points[first].value;
      first += 1;
    }
    return { date: point.date, value: sum / (i - first + 1) };
  });
}

/** Series that share a display unit go on one chart (one axis each), in the order given. */
export function groupByUnit<T extends { display: Display }>(series: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of series) {
    const group = groups.get(item.display.unit) ?? [];
    group.push(item);
    groups.set(item.display.unit, group);
  }
  return [...groups.values()];
}

/** One row per date, newest first, with each series' value on it (or null). */
export function tableRows(series: { points: Point[] }[]): { date: string; values: (number | null)[] }[] {
  const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort().reverse();
  const lookups = series.map((s) => new Map(s.points.map((p) => [p.date, p.value])));
  return dates.map((date) => ({ date, values: lookups.map((values) => values.get(date) ?? null) }));
}
