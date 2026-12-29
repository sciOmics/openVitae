import { describe, expect, it } from "vitest";
import type { ReadinessReason } from "../api/client";
import { orderedReasons, reasonText, suggestionText } from "./readiness";

const TODAY = "2026-09-30"; // a Wednesday

function reason(fields: Partial<ReadinessReason> & Pick<ReadinessReason, "kind">): ReadinessReason {
  return {
    signal: "good",
    value: null,
    low: null,
    high: null,
    usual: null,
    since: null,
    body_area: null,
    severity: null,
    ...fields,
  };
}

describe("reasonText", () => {
  it("compares overnight readings with their normal range", () => {
    expect(reasonText(reason({ kind: "hrv", value: 38, low: 45.2, high: 59.6 }), TODAY)).toBe(
      "HRV 38 ms, under your normal 45–60",
    );
    expect(reasonText(reason({ kind: "resting_hr", value: 51, low: 49, high: 53 }), TODAY)).toBe(
      "Resting heart rate 51 bpm, within your normal 49–53",
    );
  });

  it("puts sleep in hours and minutes, against the usual night", () => {
    expect(reasonText(reason({ kind: "sleep", value: 5.25, usual: 7.5 }), TODAY)).toBe(
      "Slept 5h 15m, usually 7h 30m",
    );
    expect(reasonText(reason({ kind: "sleep", value: 8 }), TODAY)).toBe("Slept 8h 0m");
  });

  it("says how the load compares", () => {
    expect(reasonText(reason({ kind: "load", signal: "caution", value: 1.62 }), TODAY)).toBe(
      "Training load up sharply: this week 1.6× your usual",
    );
  });

  it("names what's ongoing in the journal", () => {
    const knee = reason({ kind: "pain", body_area: "Knee", severity: 4, since: TODAY });
    expect(reasonText(knee, TODAY)).toBe("Knee pain (4/10), since today");
    const cold = reason({ kind: "illness", signal: "stop", since: "2026-09-28" });
    expect(reasonText(cold, TODAY)).toMatch(/^Illness, since Mon/);
  });
});

it("orders what says stop before what calls for care", () => {
  const good = reason({ kind: "sleep" });
  const caution = reason({ kind: "hrv", signal: "caution" });
  const stop = reason({ kind: "illness", signal: "stop" });
  expect(orderedReasons([good, caution, stop])).toEqual([stop, caution, good]);
});

describe("suggestionText", () => {
  const base = { planned_id: "a", title: "Intervals", other_id: null, other_title: null };
  it("moves to tomorrow or a weekday", () => {
    expect(suggestionText({ ...base, kind: "move", to_date: "2026-10-01" }, TODAY)).toBe(
      "Move Intervals to tomorrow?",
    );
    expect(suggestionText({ ...base, kind: "move", to_date: "2026-10-02" }, TODAY)).toMatch(
      /^Move Intervals to Fri\?$/,
    );
  });

  it("swaps with a later, easier session", () => {
    const swap = { ...base, kind: "swap" as const, to_date: "2026-10-02", other_id: "b", other_title: "Easy run" };
    expect(suggestionText(swap, TODAY)).toBe("Swap Intervals with Fri's Easy run?");
  });
});
