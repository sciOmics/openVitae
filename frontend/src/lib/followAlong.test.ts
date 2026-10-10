import { describe, expect, it } from "vitest";
import {
  follow,
  GET_READY_SECONDS,
  initialState,
  routineSteps,
  SWITCH_SIDES_SECONDS,
  type FollowAction,
  type FollowState,
  type Step,
} from "./followAlong";
import type { DraftSet } from "./workoutDraft";

function set(name: string, counts: "time" | "reps", fields: { duration?: string; perSide?: boolean; done?: boolean } = {}) {
  return {
    key: name,
    exercise: {
      id: name,
      name,
      load: "none",
      counts,
      per_side: fields.perSide ?? false,
      implements: 1,
      default_unit: null,
    },
    templateItemId: null,
    implements: 1,
    values: { reps: counts === "reps" ? 10 : "", weight: "", unit: "kg", level: "", duration: fields.duration ?? "", distance: "" },
    done: fields.done ?? false,
    hint: null,
  } as DraftSet;
}

// A routine: a 30 s stretch on each side, ten cat-cows, and a hold with no target.
const sets = [
  set("Pigeon pose", "time", { duration: "0:30", perSide: true }),
  set("Cat-cow", "reps"),
  set("Dead hang", "time"),
];

/** Run actions in order, collecting the sets they complete. */
function run(state: FollowState, steps: Step[], actions: FollowAction[]) {
  const completed: { setIndex: number; seconds: number | null }[] = [];
  for (const action of actions) {
    const result = follow(state, action, steps);
    state = result.state;
    if (result.completed) completed.push(result.completed);
  }
  return { state, completed };
}

describe("following a routine", () => {
  const steps = routineSteps(sets);

  it("turns sets into steps, both sides for a per-side hold", () => {
    expect(steps.map((s) => [s.setIndex, s.side, s.kind, s.seconds])).toEqual([
      [0, "left", "countdown", 30],
      [0, "right", "countdown", 30],
      [1, null, "manual", null],
      [2, null, "stopwatch", null],
    ]);
  });

  it("counts down each side, with a short pause to switch, then completes the set", () => {
    const start = initialState(steps, sets);
    expect(start).toMatchObject({ step: 0, phase: "ready" });
    const { state, completed } = run(start, steps, [
      { type: "start", now: 0 },
      { type: "timeUp", now: 30_000 }, // left side done: get ready to switch
    ]);
    expect(state).toEqual({ step: 1, phase: "getReady", mark: 30_000 + SWITCH_SIDES_SECONDS * 1000, held: null });
    expect(completed).toEqual([]); // not until the right side is done
    const after = run(state, steps, [
      { type: "timeUp", now: 35_000 }, // the right side starts by itself
      { type: "timeUp", now: 65_000 },
    ]);
    expect(after.completed).toEqual([{ setIndex: 0, seconds: 30 }]);
    // Next is tapped through, so there's no get-ready countdown.
    expect(after.state).toMatchObject({ step: 2, phase: "ready" });
  });

  it("pauses and resumes a countdown, and ending early records the time done", () => {
    const { state, completed } = run(initialState(steps, sets), steps, [
      { type: "start", now: 0 },
      { type: "pause", now: 10_000 },
      { type: "resume", now: 60_000 }, // a long pause doesn't count
      { type: "done", now: 65_000 }, // left side ended after 15 s
      { type: "done", now: 66_000 }, // skip the switch countdown
      { type: "done", now: 78_000 }, // right side ended after 12 s
    ]);
    expect(completed).toEqual([{ setIndex: 0, seconds: 12 }]);
    expect(state.step).toBe(2);
  });

  it("taps through reps, times a hold with a stopwatch, and finishes", () => {
    const fromCatCow: FollowState = { step: 2, phase: "ready", mark: null, held: null };
    const { state, completed } = run(fromCatCow, steps, [
      { type: "done", now: 0 },
      { type: "done", now: 1000 }, // a stopwatch needs Start first: nothing happens
      { type: "start", now: 2000 },
      { type: "done", now: 49_400 },
    ]);
    expect(completed).toEqual([
      { setIndex: 1, seconds: null },
      { setIndex: 2, seconds: 47 },
    ]);
    expect(state.phase).toBe("finished");
  });

  it("gets ready before the next timed step, and can skip or go back", () => {
    const routine = [set("Cat-cow", "reps"), set("Plank", "time", { duration: "1:00" })];
    const twoSteps = routineSteps(routine);
    const { state } = run(initialState(twoSteps, routine), twoSteps, [{ type: "done", now: 5000 }]);
    expect(state).toEqual({ step: 1, phase: "getReady", mark: 5000 + GET_READY_SECONDS * 1000, held: null });
    expect(run(state, twoSteps, [{ type: "back" }]).state).toMatchObject({ step: 0, phase: "ready" });
    expect(run(state, twoSteps, [{ type: "skip" }]).state).toMatchObject({ step: 2, phase: "finished" });
  });

  it("picks up where it left off", () => {
    const resumed = [set("Pigeon pose", "time", { duration: "0:30", perSide: true, done: true }), set("Cat-cow", "reps")];
    expect(initialState(routineSteps(resumed), resumed)).toMatchObject({ step: 2, phase: "ready" });
  });
});
