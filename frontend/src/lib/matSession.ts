/**
 * A martial-arts session's details, kept in the activity's extras: rounds of a set length, and
 * the time spent sparring and drilling. Also how a rank reads with its stripes.
 */
import type { SessionPlan } from "../api/client";
import { formatDuration } from "./units";

/** Blocks of a class plan that count as sparring, and as drilling. */
const SPARRING_BLOCKS = new Set(["positional", "rolling"]);
const DRILLING_BLOCKS = new Set(["drill", "technique"]);

export type MatExtras = {
  rounds?: number;
  round_s?: number;
  sparring_s?: number;
  drilling_s?: number;
};

export const MAT_KEYS = ["rounds", "round_s", "sparring_s", "drilling_s"] as const;

function numberOf(extra: Record<string, unknown>, key: string): number | null {
  const value = extra[key];
  return typeof value === "number" ? value : null;
}

/** The details an activity has, from its extras. */
export function matExtras(extra: Record<string, unknown>): MatExtras {
  const out: MatExtras = {};
  for (const key of MAT_KEYS) {
    const value = numberOf(extra, key);
    if (value != null) out[key] = value;
  }
  return out;
}

/** ``extra`` with the details replaced: blanks are left out. */
export function withMatExtras(extra: Record<string, unknown>, details: MatExtras): Record<string, unknown> {
  const out: Record<string, unknown> = { ...extra };
  for (const key of MAT_KEYS) {
    delete out[key];
    const value = details[key];
    if (value != null && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

/** Sparring and drilling time from the blocks of a class plan that were done. */
export function blockTimes(items: Pick<SessionPlan["items"][number], "block" | "minutes">[]): MatExtras {
  let sparring = 0;
  let drilling = 0;
  for (const item of items) {
    const seconds = (item.minutes ?? 0) * 60;
    if (SPARRING_BLOCKS.has(item.block)) sparring += seconds;
    if (DRILLING_BLOCKS.has(item.block)) drilling += seconds;
  }
  return {
    ...(sparring ? { sparring_s: sparring } : {}),
    ...(drilling ? { drilling_s: drilling } : {}),
  };
}

function minutes(seconds: number): string {
  return `${Math.round(seconds / 60)} min`;
}

/** Tiles for an activity's page: "Rounds 5 × 5:00", "Sparring 25 min", "Drilling 30 min". */
export function matTiles(extra: Record<string, unknown>): { label: string; value: string }[] {
  const details = matExtras(extra);
  const tiles = [];
  if (details.rounds != null) {
    const length = details.round_s != null ? ` × ${formatDuration(details.round_s)}` : "";
    tiles.push({ label: "Rounds", value: `${details.rounds}${length}` });
  }
  if (details.sparring_s) tiles.push({ label: "Sparring", value: minutes(details.sparring_s) });
  if (details.drilling_s) tiles.push({ label: "Drilling", value: minutes(details.drilling_s) });
  return tiles;
}

/** "Blue belt · 2 stripes", "Blue belt · 1 stripe", or just the title. */
export function rankLabel(title: string, stripes: number | null | undefined): string {
  if (!stripes) return title;
  return `${title} · ${stripes} ${stripes === 1 ? "stripe" : "stripes"}`;
}
