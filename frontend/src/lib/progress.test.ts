import { describe, expect, it } from "vitest";
import type { ExerciseProgress, SessionSummary } from "../api/client";
import { progressMetric, progressUnit } from "./progress";

describe("exercise progress", () => {
  it("measures loaded lifts by weight and everything else by its count", () => {
    expect(progressMetric({ load: "weight", counts: "reps" })).toBe("weight");
    expect(progressMetric({ load: "none", counts: "reps" })).toBe("reps");
    expect(progressMetric({ load: "level", counts: "reps" })).toBe("reps");
    expect(progressMetric({ load: "none", counts: "time" })).toBe("time");
  });

  it("charts in the unit last entered, else the exercise's, else the profile's", () => {
    const session = (top_unit: SessionSummary["top_unit"]) => ({ top_unit }) as SessionSummary;
    const progress = (units: SessionSummary["top_unit"][], default_unit: "kg" | "lb" | null) =>
      ({ sessions: units.map(session), exercise: { default_unit } }) as ExerciseProgress;
    expect(progressUnit(progress(["kg", "lb", null], null), "kg")).toBe("lb");
    expect(progressUnit(progress([null], "kg"), "lb")).toBe("kg");
    expect(progressUnit(progress([], null), "lb")).toBe("lb");
  });
});
