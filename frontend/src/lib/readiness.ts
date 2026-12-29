import type { Readiness, ReadinessReason, ReadinessSuggestion } from "../api/client";
import { addDays, formatDayLabel, formatWeekday } from "./dates";
import { symptomName } from "./symptoms";
import { formatHoursMinutes } from "./units";

export type Verdict = NonNullable<Readiness["verdict"]>;

export const VERDICTS: Record<Verdict, { title: string; text: string; color: string }> = {
  go: { title: "Good to go", text: "Nothing says hold back: train as planned.", color: "teal" },
  easy: {
    title: "Take it easy",
    text: "Keep today light, or keep the hard session for another day.",
    color: "yellow",
  },
  rest: { title: "Rest today", text: "A day off now is worth more than a session.", color: "red" },
};

const ORDER: Record<ReadinessReason["signal"], number> = { stop: 0, caution: 1, good: 2 };

/** What says stop first, then what calls for care, then what's fine. */
export function orderedReasons(reasons: ReadinessReason[]): ReadinessReason[] {
  return [...reasons].sort((a, b) => ORDER[a.signal] - ORDER[b.signal]);
}

function againstNormal(reason: ReadinessReason): string {
  const { value, low, high } = reason;
  if (value == null || low == null || high == null) return "";
  const where = value < low ? "under" : value > high ? "above" : "within";
  return `, ${where} your normal ${Math.round(low)}–${Math.round(high)}`;
}

function hours(value: number): string {
  return formatHoursMinutes(value * 3600);
}

/** One line for a reason: "HRV 38 ms, under your normal 45–60". */
export function reasonText(reason: ReadinessReason, today: string): string {
  const value = reason.value ?? 0;
  switch (reason.kind) {
    case "hrv":
      return `HRV ${Math.round(value)} ms${againstNormal(reason)}`;
    case "resting_hr":
      return `Resting heart rate ${Math.round(value)} bpm${againstNormal(reason)}`;
    case "sleep":
      return `Slept ${hours(value)}${reason.usual != null ? `, usually ${hours(reason.usual)}` : ""}`;
    case "load":
      return reason.signal === "good"
        ? `Training load steady: this week ${value.toFixed(1)}× your usual`
        : `Training load up sharply: this week ${value.toFixed(1)}× your usual`;
    case "garmin":
      return `Garmin training readiness ${Math.round(value)} of 100`;
    default: {
      const name = symptomName({ kind: reason.kind, body_area: reason.body_area ?? null });
      const severity = reason.severity != null ? ` (${reason.severity}/10)` : "";
      const since = reason.since ? `, since ${reason.since === today ? "today" : formatDayLabel(reason.since, today)}` : "";
      return `${name}${severity}${since}`;
    }
  }
}

function dayName(iso: string, today: string): string {
  return iso === addDays(today, 1) ? "tomorrow" : formatWeekday(iso);
}

/** "Swap Intervals with Thu's Easy run?" or "Move Long run to tomorrow?" */
export function suggestionText(suggestion: ReadinessSuggestion, today: string): string {
  const day = dayName(suggestion.to_date, today);
  if (suggestion.kind === "swap") {
    const when = day === "tomorrow" ? "tomorrow's" : `${day}'s`;
    return `Swap ${suggestion.title} with ${when} ${suggestion.other_title}?`;
  }
  return `Move ${suggestion.title} to ${day}?`;
}

const KEPT_KEY = "openvitae.readiness-kept";

/** Whether the plan was kept as it is today, so the suggestion stays out of the way. */
export function planKept(today: string): boolean {
  try {
    return localStorage.getItem(KEPT_KEY) === today;
  } catch {
    return false;
  }
}

export function keepPlan(today: string): void {
  try {
    localStorage.setItem(KEPT_KEY, today);
  } catch {
    // No storage: the suggestion comes back next time.
  }
}
