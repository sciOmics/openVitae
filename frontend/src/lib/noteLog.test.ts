import { describe, expect, it } from "vitest";
import type { LogProposal, ProposedSet } from "../api/client";
import { describeActivity, describeGroup, groupSets, workoutToSave } from "./noteLog";

const set = (exercise: string, fields: Partial<ProposedSet> = {}): ProposedSet => ({
  exercise_id: exercise === "Zercher squat" ? null : `id-${exercise}`,
  exercise,
  reps: 8,
  load_kg: 61.235,
  load_unit: "lb",
  implements: 1,
  level: null,
  duration_s: null,
  distance_m: null,
  per_side: false,
  ...fields,
});

const proposal = (sets: ProposedSet[]): LogProposal => ({
  date: "2026-10-09",
  workout: { title: "Upper", duration_s: null, sets },
  activities: [],
  measurements: [],
  notes: [],
});

describe("note logging", () => {
  const sets = [set("Bench press"), set("Bench press"), set("Bench press"), set("Zercher squat", { reps: 5 })];

  it("shows identical sets as one line", () => {
    const groups = groupSets(sets);
    expect(groups.map((g) => [g.first, g.count])).toEqual([
      [0, 3],
      [3, 1],
    ]);
    expect(describeGroup(groups[0])).toBe("8 × 135 lb, 3 sets");
  });

  it("saves only once every set has an exercise", () => {
    expect(workoutToSave(proposal(sets), {}, "2026-10-09", "w1")).toBeNull();
    const workout = workoutToSave(proposal(sets), { 3: "id-Front squat" }, "2026-10-09", "w1")!;
    expect(workout.sets.map((s) => s.exercise_id)).toEqual([
      "id-Bench press",
      "id-Bench press",
      "id-Bench press",
      "id-Front squat",
    ]);
    expect(workout.sets[3]).not.toHaveProperty("exercise");
    expect(workout.title).toBe("Upper");
  });

  it("describes an activity in a line", () => {
    const bike = { type: "bike", title: null, duration_s: 1200, distance_m: 8000, rpe: 3, notes: null };
    expect(describeActivity(bike, "Bike ride", (m) => `${m / 1000} km`)).toBe("Bike ride · 20m · 8 km · effort 3");
  });
});
