import type { RecoveryPoint } from "../api/client";

export type Tone = "good" | "neutral" | "warning";

/** The usual range for the load ratio (this week's load against the last four weeks'). */
export const USUAL_RATIO = { low: 0.8, high: 1.3, sharp: 1.5 } as const;

/** What a load ratio says, in words. */
export function describeLoadRatio(ratio: number | null): { label: string; tone: Tone } | null {
  if (ratio == null) return null;
  if (ratio < USUAL_RATIO.low) return { label: "Lighter than usual", tone: "neutral" };
  if (ratio <= USUAL_RATIO.high) return { label: "In your usual range", tone: "good" };
  if (ratio <= USUAL_RATIO.sharp) return { label: "Building up quickly", tone: "warning" };
  return { label: "A sharp rise: the risk of injury is higher", tone: "warning" };
}

function format(value: number, unit: string): string {
  return unit ? `${Math.round(value)} ${unit}` : String(Math.round(value));
}

/** Where the latest 7-day average sits against your normal range. */
export function describeRecovery(
  point: RecoveryPoint | undefined,
  better: "up" | "down" | "none",
  unit: string,
): { text: string; tone: Tone } | null {
  if (!point) return null;
  const average = `7-day average ${format(point.average_7d, unit)}`;
  if (point.normal_low == null || point.normal_high == null) {
    return { text: `${average}; a normal range needs two weeks of readings`, tone: "neutral" };
  }
  const range = `${Math.round(point.normal_low)}–${format(point.normal_high, unit)}`;
  if (point.average_7d < point.normal_low) {
    const tone = better === "up" ? "warning" : "neutral";
    return { text: `${average}, below your normal range (${range})`, tone };
  }
  if (point.average_7d > point.normal_high) {
    const tone = better === "down" ? "warning" : "neutral";
    return { text: `${average}, above your normal range (${range})`, tone };
  }
  return { text: `${average}, within your normal range (${range})`, tone: "good" };
}

/** A day as a point on a time axis: noon, so it sits in the middle of the day. */
export function dayTime(iso: string): number {
  return new Date(`${iso}T12:00:00`).getTime();
}

const GARMIN_STATUSES: Record<string, string> = {
  productive: "Productive: fitness is rising",
  maintaining: "Maintaining: fitness is holding",
  recovery: "Recovery: a lighter spell",
  unproductive: "Unproductive: load is up but fitness isn't",
  detraining: "Detraining: fitness is slipping",
  peaking: "Peaking: ready to race",
  overreaching: "Overreaching: too much load",
  strained: "Strained: recovery is falling behind",
};

/** Garmin's training status code ("productive"), as a phrase to read. */
export function describeGarminStatus(status: string): string {
  return GARMIN_STATUSES[status] ?? status.charAt(0).toUpperCase() + status.slice(1);
}
