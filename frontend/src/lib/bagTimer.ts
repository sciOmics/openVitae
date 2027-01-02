/**
 * The bag workout timer: where a workout is at a given moment (getting ready, a round, rest, or
 * done), and which callout comes next. Pure, so the page only keeps the clock and speaks.
 */
import type { ActivityInput, BagWorkout } from "../api/client";

export type BagPlan = Pick<BagWorkout, "round_s" | "rest_s" | "warning_s" | "pace" | "callout_order" | "rounds">;

/** Seconds of "get ready" before the first round. */
export const READY_S = 10;

export type Phase =
  | { kind: "ready"; left: number }
  | { kind: "round"; round: number; left: number; into: number }
  | { kind: "rest"; next: number; left: number }
  | { kind: "done" };

/** The whole length: ready, the rounds, and the rests between them (none after the last). */
export function totalSeconds(plan: BagPlan): number {
  const n = plan.rounds.length;
  return READY_S + n * plan.round_s + Math.max(0, n - 1) * plan.rest_s;
}

/** Where the workout is ``elapsed`` seconds after Start (paused time left out). Rounds count
 * from 1. ``left`` is the seconds remaining in the phase; ``into`` the seconds into a round. */
export function phaseAt(plan: BagPlan, elapsed: number): Phase {
  if (elapsed < READY_S) return { kind: "ready", left: READY_S - elapsed };
  let t = elapsed - READY_S;
  const n = plan.rounds.length;
  for (let round = 1; round <= n; round++) {
    if (t < plan.round_s) return { kind: "round", round, left: plan.round_s - t, into: t };
    t -= plan.round_s;
    if (round === n) break;
    if (t < plan.rest_s) return { kind: "rest", next: round + 1, left: plan.rest_s - t };
    t -= plan.rest_s;
  }
  return { kind: "done" };
}

/** The usual gap between callouts for each pace, in seconds. */
export const PACE_GAP: Record<string, number> = { slow: 6, medium: 4, fast: 2.5 };

export const PACE_LABEL: Record<string, string> = {
  slow: "Slow, about every 6 s",
  medium: "Medium, about every 4 s",
  fast: "Fast, about every 2–3 s",
};

/** The gap before the next callout: the pace's gap, a quarter either way, so the timing isn't
 * something to count. ``random`` is 0–1. */
export function nextGap(pace: string, random: number): number {
  const gap = PACE_GAP[pace] ?? PACE_GAP.medium;
  return gap * (0.75 + random * 0.5);
}

/** The next callout of a round. In order, it follows on from the last one (after ``count``
 * callouts so far). At random, any of them but the one just called, so none comes twice in a
 * row. ``random`` is 0–1. */
export function nextCallout(
  callouts: string[],
  order: string,
  count: number,
  last: string | null,
  random: number,
): string | null {
  if (callouts.length === 0) return null;
  if (order === "in_order") return callouts[count % callouts.length];
  const choices = callouts.length > 1 && last != null ? callouts.filter((c) => c !== last) : callouts;
  return choices[Math.min(choices.length - 1, Math.floor(random * choices.length))];
}

/** "5 rounds × 3:00, 1:00 rest" */
export function bagSummary(plan: BagPlan): string {
  const n = plan.rounds.length;
  const rounds = `${n} ${n === 1 ? "round" : "rounds"} × ${clock(plan.round_s)}`;
  return n > 1 && plan.rest_s ? `${rounds}, ${clock(plan.rest_s)} rest` : rounds;
}

/** 3:00, 0:45, 12:30 */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type BagLog = { date: string; minutes: number | null; rpe: number | null; notes: string; rounds: number };

/** A finished (or ended) workout, logged as a session of its discipline with its rounds. */
export function bagPayload(
  workout: Pick<BagWorkout, "name" | "discipline" | "round_s">,
  log: BagLog,
  id: string = crypto.randomUUID(),
): ActivityInput {
  return {
    id,
    type: workout.discipline,
    title: workout.name,
    date: log.date,
    start_time: null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    duration_s: log.minutes ? log.minutes * 60 : null,
    rpe: log.rpe,
    notes: log.notes.trim() || null,
    extra: log.rounds > 0 ? { rounds: log.rounds, round_s: workout.round_s } : {},
  };
}
