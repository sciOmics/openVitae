import { describe, expect, it } from "vitest";
import { compactSet, describeSet, hasCount, setUnit, valuesFromApi, valuesToApi, type SetShape } from "./sets";

const lift: SetShape = { load: "weight", counts: "reps", per_side: false };
const cable: SetShape = { load: "level", counts: "reps", per_side: false };
const hang: SetShape = { load: "none", counts: "time", per_side: false };
const row: SetShape = { load: "weight", counts: "reps", per_side: true };

describe("set values", () => {
  it("round-trips a dumbbell weight typed in pounds", () => {
    const typed = { reps: 10, weight: 45, unit: "lb" as const, level: "", duration: "", distance: "" };
    const api = valuesToApi(typed, lift);
    expect(api.load_kg).toBeCloseTo(20.41, 2);
    expect(api.load_unit).toBe("lb");
    expect(valuesFromApi(api, "lb").weight).toBe(45);
  });

  it("keeps only the values that apply to the exercise", () => {
    const typed = { reps: 10, weight: 40, unit: "kg" as const, level: "#7", duration: "1:00", distance: "" };
    expect(valuesToApi(typed, cable)).toEqual({
      reps: 10,
      duration_s: null,
      distance_m: null,
      load_kg: null,
      load_unit: null,
      level: "#7",
    });
    expect(valuesToApi(typed, hang).duration_s).toBe(60);
    expect(valuesToApi(typed, hang).reps).toBeNull();
  });

  it("knows when a set is missing its count", () => {
    const empty = { reps: "", weight: 45, unit: "lb" as const, level: "", duration: "", distance: "" };
    expect(hasCount(empty, lift)).toBe(false);
    expect(hasCount({ ...empty, reps: 8 }, lift)).toBe(true);
    expect(hasCount({ ...empty, duration: "0:30" }, hang)).toBe(true);
  });

  it("picks the unit: as entered, then the exercise's, then the profile's", () => {
    expect(setUnit("kg", { default_unit: "lb" }, "lb")).toBe("kg");
    expect(setUnit(null, { default_unit: "kg" }, "lb")).toBe("kg");
    expect(setUnit(null, { default_unit: null }, "lb")).toBe("lb");
  });
});

describe("describeSet", () => {
  const none = { reps: null, duration_s: null, distance_m: null, load_kg: null, load_unit: null, level: null };

  it("describes common sets", () => {
    expect(
      describeSet({ ...none, reps: 10, load_kg: 20.4117, load_unit: "lb", implements: 2 }, lift),
    ).toBe("10 × 45 lb each");
    expect(describeSet({ ...none, reps: 12, load_kg: 27.2155, load_unit: "lb" }, row)).toBe(
      "12/side × 60 lb",
    );
    expect(describeSet({ ...none, reps: 10, level: "#7" }, cable)).toBe("10 × #7");
    expect(describeSet({ ...none, duration_s: 30 }, hang)).toBe("0:30");
  });
});

describe("compactSet", () => {
  const none = { reps: null, duration_s: null, distance_m: null, load_kg: null, load_unit: null, level: null };

  it("puts the load first, in the column's unit, with no unit named", () => {
    expect(compactSet({ ...none, reps: 10, load_kg: 20.4117, load_unit: "lb" }, lift, "lb")).toBe("45 × 10");
    expect(compactSet({ ...none, reps: 8, load_kg: 60, load_unit: "kg" }, lift, "kg")).toBe("60 × 8");
    expect(compactSet({ ...none, reps: 12, load_kg: 27.2155, load_unit: "lb" }, row, "lb")).toBe("60 × 12/side");
    expect(compactSet({ ...none, reps: 10, level: "#7" }, cable, "kg")).toBe("#7 × 10");
    expect(compactSet({ ...none, duration_s: 45 }, hang, "kg")).toBe("0:45");
  });
});
