/**
 * Following a routine along with a timer: each set becomes a step (two for a timed hold done on
 * each side), and a small state machine moves through them. It is pure: every action carries
 * the current time, so the transitions can be tested without real clocks.
 */
import { parseDuration } from "./units";
import type { DraftSet } from "./workoutDraft";

export type Step = {
  setIndex: number;
  side: "left" | "right" | null;
  /** How the step is done: a countdown, a stopwatch (a hold with no target), or tapping Done. */
  kind: "countdown" | "stopwatch" | "manual";
  /** The countdown's length; null otherwise. */
  seconds: number | null;
};

/** A routine's steps: one per set, or left then right for a timed set done on each side. */
export function routineSteps(sets: DraftSet[]): Step[] {
  return sets.flatMap((set, setIndex): Step[] => {
    if (set.exercise.counts !== "time") return [{ setIndex, side: null, kind: "manual", seconds: null }];
    const seconds = parseDuration(set.values.duration, "seconds");
    const kind = seconds ? "countdown" : "stopwatch";
    const sides: Step["side"][] = set.exercise.per_side ? ["left", "right"] : [null];
    return sides.map((side) => ({ setIndex, side, kind, seconds: seconds || null }));
  });
}

/** Where to pick up: the first step of the first set not yet done (the end if all are). */
export function firstOpenStep(steps: Step[], sets: DraftSet[]): number {
  const index = steps.findIndex((step) => !sets[step.setIndex]?.done);
  return index === -1 ? steps.length : index;
}

export type Phase = "ready" | "running" | "paused" | "getReady" | "finished";

export type FollowState = {
  step: number;
  phase: Phase;
  /** Running a countdown or getting ready: when it ends. Running a stopwatch: when it started. */
  mark: number | null;
  /** Paused: the milliseconds left (countdown) or elapsed (stopwatch). */
  held: number | null;
};

export type FollowAction =
  | { type: "start"; now: number }
  | { type: "pause"; now: number }
  | { type: "resume"; now: number }
  /** Tap Done: finish a step that has no timer, stop a stopwatch, end a countdown early. */
  | { type: "done"; now: number }
  /** A countdown, or the get-ready pause, has reached zero. */
  | { type: "timeUp"; now: number }
  | { type: "skip" }
  | { type: "back" };

export type FollowResult = {
  state: FollowState;
  /** A set that was just completed, with the seconds it took when it was timed. */
  completed?: { setIndex: number; seconds: number | null };
};

export const GET_READY_SECONDS = 10;
export const SWITCH_SIDES_SECONDS = 5;

export function initialState(steps: Step[], sets: DraftSet[]): FollowState {
  const step = firstOpenStep(steps, sets);
  return { step, phase: step >= steps.length ? "finished" : "ready", mark: null, held: null };
}

function begin(step: number, steps: Step[], now: number): FollowState {
  const current = steps[step];
  if (current.kind === "countdown") {
    return { step, phase: "running", mark: now + current.seconds! * 1000, held: null };
  }
  // A stopwatch waits for Start (holds "as long as you can" start on your own count).
  return { step, phase: "ready", mark: null, held: null };
}

/** After a step: get ready for the next timed one, or simply show the next one. */
function advance(from: number, steps: Step[], now: number): FollowState {
  const next = from + 1;
  if (next >= steps.length) return { step: next, phase: "finished", mark: null, held: null };
  if (steps[next].kind !== "countdown") return { step: next, phase: "ready", mark: null, held: null };
  const switching = steps[next].setIndex === steps[from].setIndex;
  const wait = switching ? SWITCH_SIDES_SECONDS : GET_READY_SECONDS;
  return { step: next, phase: "getReady", mark: now + wait * 1000, held: null };
}

/** Finish the current step; the set is complete once its last side is. */
function complete(state: FollowState, steps: Step[], now: number, seconds: number | null): FollowResult {
  const step = steps[state.step];
  const result: FollowResult = { state: advance(state.step, steps, now) };
  if (step.side !== "left") result.completed = { setIndex: step.setIndex, seconds };
  return result;
}

/** Seconds done so far on the current timed step. */
function elapsedSeconds(state: FollowState, step: Step, now: number): number {
  if (step.kind === "countdown") {
    const left = state.phase === "paused" ? state.held! : state.mark! - now;
    return Math.max(0, Math.round(step.seconds! - left / 1000));
  }
  const elapsed = state.phase === "paused" ? state.held! : now - state.mark!;
  return Math.max(0, Math.round(elapsed / 1000));
}

export function follow(state: FollowState, action: FollowAction, steps: Step[]): FollowResult {
  const step = steps[state.step] as Step | undefined;
  switch (action.type) {
    case "start":
      if (state.phase !== "ready" || !step) return { state };
      if (step.kind === "countdown") return { state: begin(state.step, steps, action.now) };
      if (step.kind === "stopwatch") {
        return { state: { ...state, phase: "running", mark: action.now, held: null } };
      }
      return { state };
    case "pause":
      if (state.phase !== "running" || !step) return { state };
      return {
        state: {
          ...state,
          phase: "paused",
          held: step.kind === "countdown" ? state.mark! - action.now : action.now - state.mark!,
          mark: null,
        },
      };
    case "resume":
      if (state.phase !== "paused" || !step) return { state };
      return {
        state: {
          ...state,
          phase: "running",
          mark: step.kind === "countdown" ? action.now + state.held! : action.now - state.held!,
          held: null,
        },
      };
    case "timeUp":
      if (state.phase === "getReady") return { state: begin(state.step, steps, action.now) };
      if (state.phase === "running" && step?.kind === "countdown") {
        return complete(state, steps, action.now, step.seconds);
      }
      return { state };
    case "done":
      if (!step) return { state };
      if (state.phase === "getReady") return { state: begin(state.step, steps, action.now) };
      if (state.phase === "running" || state.phase === "paused") {
        return complete(state, steps, action.now, elapsedSeconds(state, step, action.now));
      }
      if (state.phase === "ready" && step.kind !== "stopwatch") {
        return complete(state, steps, action.now, step.seconds);
      }
      return { state };
    case "skip": {
      if (state.step >= steps.length) return { state };
      const next = state.step + 1;
      return {
        state: { step: next, phase: next >= steps.length ? "finished" : "ready", mark: null, held: null },
      };
    }
    case "back":
      return { state: { step: Math.max(0, state.step - 1), phase: "ready", mark: null, held: null } };
  }
}
