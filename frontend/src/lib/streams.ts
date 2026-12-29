/**
 * Working with an activity's samples: columns of equal length, ``t`` in seconds from the start
 * and any of ``lat``/``lon`` (degrees), ``alt`` and ``dist`` (metres), ``speed`` (m/s), ``hr``,
 * ``cad`` and ``power``. Missing samples are null.
 */
import { METRES_PER_MILE, type DistanceUnit } from "./units";

export type Columns = Record<string, (number | null)[]>;

/** Slower than this (m/s) counts as stopped, as on the server. */
export const MOVING_SPEED = 0.5;
// A sample counts for at most this long in averages over time; longer gaps are pauses.
const MAX_SAMPLE_SPAN_S = 30;

export function unitMetres(unit: DistanceUnit): number {
  return unit === "km" ? 1000 : METRES_PER_MILE;
}

/**
 * Speed (m/s) at each sample from the distance covered in a window around it, which smooths
 * out GPS jitter. Null where distance is missing, or while stopped.
 */
export function smoothedSpeed(columns: Columns, windowS = 20): (number | null)[] {
  const t = columns.t ?? [];
  const dist = columns.dist ?? [];
  const half = windowS / 2;
  const speeds: (number | null)[] = [];
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < t.length; i += 1) {
    const now = t[i]!;
    while (lo < i && t[lo]! < now - half) lo += 1;
    while (hi + 1 < t.length && t[hi + 1]! <= now + half) hi += 1;
    const from = firstKnown(dist, lo, i);
    const to = lastKnown(dist, i, hi);
    if (from === null || to === null || t[to]! <= t[from]!) {
      speeds.push(null);
      continue;
    }
    const speed = (dist[to]! - dist[from]!) / (t[to]! - t[from]!);
    speeds.push(speed >= MOVING_SPEED ? speed : null);
  }
  return speeds;
}

function firstKnown(values: (number | null)[], from: number, to: number): number | null {
  for (let i = from; i <= to; i += 1) if (values[i] != null) return i;
  return null;
}

function lastKnown(values: (number | null)[], from: number, to: number): number | null {
  for (let i = to; i >= from; i -= 1) if (values[i] != null) return i;
  return null;
}

/** Seconds per kilometre or mile at each sample (null while stopped). */
export function paceSeries(columns: Columns, unit: DistanceUnit): (number | null)[] {
  const metres = unitMetres(unit);
  return smoothedSpeed(columns).map((speed) => (speed ? metres / speed : null));
}

/** Kilometres or miles per hour at each sample (null while stopped). */
export function speedSeries(columns: Columns, unit: DistanceUnit): (number | null)[] {
  const metres = unitMetres(unit);
  return smoothedSpeed(columns).map((speed) => (speed ? (speed * 3600) / metres : null));
}

/** Time-weighted mean of ``values`` between two sample indexes (end exclusive). */
function meanOver(t: (number | null)[], values: (number | null)[], from: number, to: number) {
  let total = 0;
  let weight = 0;
  for (let i = from; i < to; i += 1) {
    const value = values[i];
    if (value == null || i + 1 >= t.length) continue;
    const span = Math.min(t[i + 1]! - t[i]!, MAX_SAMPLE_SPAN_S);
    if (span <= 0) continue;
    total += value * span;
    weight += span;
  }
  return weight > 0 ? total / weight : null;
}

/** Altitude changes smaller than this (m) are noise when adding up climbing, as on the server. */
const CLIMB_THRESHOLD_M = 2;

function climb(altitudes: (number | null)[], from: number, to: number) {
  let gain = 0;
  let loss = 0;
  let reference: number | null = null;
  for (let i = from; i <= to && i < altitudes.length; i += 1) {
    const altitude = altitudes[i];
    if (altitude == null) continue;
    if (reference === null) {
      reference = altitude;
    } else if (altitude - reference >= CLIMB_THRESHOLD_M) {
      gain += altitude - reference;
      reference = altitude;
    } else if (reference - altitude >= CLIMB_THRESHOLD_M) {
      loss += reference - altitude;
      reference = altitude;
    }
  }
  return { gain, loss };
}

export type Split = {
  /** 1 for the first kilometre or mile. */
  number: number;
  /** Metres covered: a whole unit, except perhaps the last split. */
  distanceM: number;
  seconds: number;
  /** Seconds per kilometre, as everywhere else (formatPace shows it per mile if need be). */
  paceSPerKm: number;
  avgHr: number | null;
  gainM: number | null;
  lossM: number | null;
};

/** Time at which ``target`` metres were reached, interpolated between samples. */
function timeAtDistance(t: (number | null)[], dist: (number | null)[], target: number, from: number) {
  let previous: number | null = null;
  for (let i = from; i < dist.length; i += 1) {
    const d = dist[i];
    if (d == null) continue;
    if (d >= target) {
      if (previous === null || dist[previous]! === d) return { index: i, time: t[i]! };
      const fraction = (target - dist[previous]!) / (d - dist[previous]!);
      return { index: i, time: t[previous]! + fraction * (t[i]! - t[previous]!) };
    }
    previous = i;
  }
  return null;
}

/** Splits for each whole kilometre or mile, plus what's left over (if 50 m or more). */
export function splits(columns: Columns, unit: DistanceUnit): Split[] {
  const t = columns.t ?? [];
  const dist = columns.dist ?? [];
  const hr = columns.hr ?? [];
  const alt = columns.alt ?? [];
  const lastIndex = lastKnown(dist, 0, dist.length - 1);
  if (lastIndex === null) return [];
  const total = dist[lastIndex]!;
  const step = unitMetres(unit);
  const result: Split[] = [];
  let startIndex = firstKnown(dist, 0, dist.length - 1)!;
  let startTime = t[startIndex]!;
  let startDistance = dist[startIndex]!;
  for (let number = 1; startDistance < total; number += 1) {
    const target = Math.min(startDistance + step, total);
    if (target - startDistance < 50 && target === total) break;
    const reached = timeAtDistance(t, dist, target, startIndex);
    if (reached === null) break;
    const seconds = reached.time - startTime;
    const distanceM = target - startDistance;
    const { gain, loss } = climb(alt, startIndex, reached.index);
    const hasAltitude = alt.some((a) => a != null);
    result.push({
      number,
      distanceM,
      seconds,
      paceSPerKm: distanceM > 0 ? (seconds / distanceM) * 1000 : 0,
      avgHr: meanOver(t, hr, startIndex, reached.index),
      gainM: hasAltitude ? gain : null,
      lossM: hasAltitude ? loss : null,
    });
    startIndex = reached.index;
    startTime = reached.time;
    startDistance = target;
  }
  return result;
}

export type ZoneTime = {
  zone: number;
  name: string;
  /** Heart rate range, in beats per minute (``high`` is null for the top zone). */
  low: number;
  high: number | null;
  seconds: number;
};

/** Heart-rate zones as shares of the maximum: the five most watches use by default. */
export const ZONES = [
  { zone: 1, name: "Warm up", from: 0.5 },
  { zone: 2, name: "Easy", from: 0.6 },
  { zone: 3, name: "Aerobic", from: 0.7 },
  { zone: 4, name: "Threshold", from: 0.8 },
  { zone: 5, name: "Maximum", from: 0.9 },
] as const;

/** Time spent in each zone. Time below zone 1 isn't counted. */
export function timeInZones(columns: Columns, maxHr: number): ZoneTime[] {
  const t = columns.t ?? [];
  const hr = columns.hr ?? [];
  const bounds = ZONES.map((z) => Math.round(z.from * maxHr));
  const zones: ZoneTime[] = ZONES.map((z, i) => ({
    zone: z.zone,
    name: z.name,
    low: bounds[i],
    high: i + 1 < bounds.length ? bounds[i + 1] - 1 : null,
    seconds: 0,
  }));
  for (let i = 0; i + 1 < t.length; i += 1) {
    const value = hr[i];
    if (value == null) continue;
    const span = Math.min(t[i + 1]! - t[i]!, MAX_SAMPLE_SPAN_S);
    if (span <= 0) continue;
    for (let z = zones.length - 1; z >= 0; z -= 1) {
      if (value >= bounds[z]) {
        zones[z].seconds += span;
        break;
      }
    }
  }
  return zones;
}

/** Your maximum heart rate: as set in your profile, else estimated from age (208 − 0.7 × age). */
export function maxHeartRate(
  profile: { max_hr: number | null; birth_date: string | null },
  today: string,
): { bpm: number; estimated: boolean } | null {
  if (profile.max_hr) return { bpm: profile.max_hr, estimated: false };
  if (!profile.birth_date) return null;
  const [year, month, day] = profile.birth_date.split("-").map(Number);
  const [nowYear, nowMonth, nowDay] = today.split("-").map(Number);
  const age = nowYear - year - (nowMonth < month || (nowMonth === month && nowDay < day) ? 1 : 0);
  if (age < 10 || age > 100) return null;
  return { bpm: Math.round(208 - 0.7 * age), estimated: true };
}

export type RoutePath = {
  /** SVG path data in a ``width`` × ``height`` box. */
  d: string;
  start: [number, number];
  end: [number, number];
  width: number;
  height: number;
};

/**
 * The route drawn to fit a box, with no map underneath: positions are projected flat (fine at
 * the scale of one activity) with east–west distances shrunk by the cosine of the latitude.
 */
export function routePath(columns: Columns, width: number, height: number, margin = 12) {
  const lat = columns.lat ?? [];
  const lon = columns.lon ?? [];
  const points: [number, number][] = [];
  for (let i = 0; i < lat.length; i += 1) {
    if (lat[i] != null && lon[i] != null) points.push([lon[i]!, lat[i]!]);
  }
  if (points.length < 2) return null;
  const lats = points.map((p) => p[1]);
  const meanLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const squash = Math.cos((meanLat * Math.PI) / 180);
  const flat = points.map(([x, y]) => [x * squash, y] as [number, number]);
  const xs = flat.map((p) => p[0]);
  const ys = flat.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = maxX - minX || 1e-9;
  const spanY = maxY - minY || 1e-9;
  const scale = Math.min((width - 2 * margin) / spanX, (height - 2 * margin) / spanY);
  // Centre the route in the box.
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const project = ([x, y]: [number, number]): [number, number] => [
    Number((offsetX + (x - minX) * scale).toFixed(1)),
    Number((height - offsetY - (y - minY) * scale).toFixed(1)), // north is up
  ];
  const projected: [number, number][] = [];
  for (const point of flat) {
    const next = project(point);
    const last = projected[projected.length - 1];
    // Points less than a pixel apart add nothing to the drawing.
    if (!last || Math.hypot(next[0] - last[0], next[1] - last[1]) >= 1) projected.push(next);
  }
  const final = project(flat[flat.length - 1]);
  const last = projected[projected.length - 1];
  if (last[0] !== final[0] || last[1] !== final[1]) projected.push(final);
  const d = projected.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join("");
  return { d, start: projected[0], end: final, width, height } satisfies RoutePath;
}
