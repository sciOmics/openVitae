import { describe, expect, it } from "vitest";

import { bagSummary, clock, nextCallout, nextGap, phaseAt, READY_S, totalSeconds, type BagPlan } from "./bagTimer";

const plan: BagPlan = {
  round_s: 180,
  rest_s: 60,
  warning_s: 10,
  pace: "medium",
  callout_order: "random",
  rounds: [["jab", "cross"], ["teep"], []],
};

describe("phaseAt", () => {
  it("counts down to the first round, then rounds and rests", () => {
    expect(phaseAt(plan, 0)).toEqual({ kind: "ready", left: READY_S });
    expect(phaseAt(plan, READY_S)).toEqual({ kind: "round", round: 1, left: 180, into: 0 });
    expect(phaseAt(plan, READY_S + 179)).toMatchObject({ kind: "round", round: 1, left: 1 });
    expect(phaseAt(plan, READY_S + 180)).toEqual({ kind: "rest", next: 2, left: 60 });
    expect(phaseAt(plan, READY_S + 240)).toMatchObject({ kind: "round", round: 2, into: 0 });
    expect(phaseAt(plan, READY_S + 480 + 100)).toMatchObject({ kind: "round", round: 3, into: 100 });
  });

  it("has no rest after the last round", () => {
    expect(totalSeconds(plan)).toBe(READY_S + 3 * 180 + 2 * 60);
    expect(phaseAt(plan, totalSeconds(plan) - 1)).toMatchObject({ kind: "round", round: 3 });
    expect(phaseAt(plan, totalSeconds(plan))).toEqual({ kind: "done" });
  });

  it("goes straight to the next round without rest", () => {
    const noRest = { ...plan, rest_s: 0 };
    expect(phaseAt(noRest, READY_S + 180)).toMatchObject({ kind: "round", round: 2, into: 0 });
  });
});

describe("callouts", () => {
  it("never calls the same one twice in a row at random", () => {
    for (const r of [0, 0.3, 0.6, 0.99]) {
      expect(nextCallout(["jab", "cross", "hook"], "random", 4, "cross", r)).not.toBe("cross");
    }
    expect(nextCallout(["teep"], "random", 4, "teep", 0.5)).toBe("teep");
    expect(nextCallout([], "random", 0, null, 0.5)).toBeNull();
  });

  it("goes round the list in order", () => {
    const list = ["jab", "cross", "hook"];
    expect([0, 1, 2, 3].map((n) => nextCallout(list, "in_order", n, null, 0))).toEqual(["jab", "cross", "hook", "jab"]);
  });

  it("varies the gap a quarter either way", () => {
    expect(nextGap("medium", 0)).toBe(3);
    expect(nextGap("medium", 1)).toBe(5);
    expect(nextGap("fast", 0.5)).toBe(2.5);
  });
});

it("sums a workout up", () => {
  expect(bagSummary(plan)).toBe("3 rounds × 3:00, 1:00 rest");
  expect(bagSummary({ ...plan, rounds: [[]] })).toBe("1 round × 3:00");
  expect(clock(59.2)).toBe("1:00");
  expect(clock(754)).toBe("12:34");
});
