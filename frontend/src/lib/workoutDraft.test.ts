import { describe, expect, it } from "vitest";
import type { Exercise, PrefillSet, WorkoutTemplate } from "../api/client";
import { draftFromCoach, draftFromPrefill, runNote, setRuns, togglePause, workoutPayload } from "./workoutDraft";

const bench: Exercise = {
  id: "ex-bench",
  name: "Dumbbell bench press",
  category: "push",
  equipment: "dumbbell",
  load: "weight",
  counts: "reps",
  per_side: false,
  implements: 2,
  default_unit: null,
  muscles: ["chest"],
  secondary_muscles: ["front_delts", "triceps"],
  notes: null,
  archived: false,
  effort: null,
  rest_s: null,
};
const hang: Exercise = { ...bench, id: "ex-hang", name: "Dead hang", load: "none", counts: "time", implements: 1 };

const template = { id: "tpl-1", name: "Upper A", activity_type: "strength" } as WorkoutTemplate;

const prefill: PrefillSet[] = [
  {
    template_item_id: "item-1",
    exercise: bench,
    reps: 10,
    duration_s: null,
    distance_m: null,
    load_kg: 20.4117,
    load_unit: "lb",
    implements: 2,
    level: null,
    per_side: false,
    notes: null,
    source: "last_time",
    last_done_on: "2026-10-05",
    rir: 3,
  },
  {
    template_item_id: "item-2",
    exercise: hang,
    reps: null,
    duration_s: 30,
    distance_m: null,
    load_kg: null,
    load_unit: null,
    implements: 1,
    level: null,
    per_side: false,
    notes: null,
    source: "template",
    last_done_on: null,
    rir: null,
  },
];

describe("workout drafts", () => {
  it("starts a workout the coach drafted, with its targets and no template", () => {
    const line = { duration_s: null, distance_m: null, level: null };
    const draft = draftFromCoach(
      {
        name: "Coach's upper",
        activity_type: "strength",
        summary: null,
        notes: [],
        items: [
          { ...line, exercise: bench, reps: 10, load_kg: 22.68, load_unit: "lb", implements: 2, notes: "Pause low" },
          { ...line, exercise: hang, reps: null, duration_s: 40, load_kg: null, load_unit: null, implements: null, notes: null },
        ],
      },
      "kg",
    );
    expect(draft.title).toBe("Coach's upper");
    expect(draft.templateId).toBeNull();
    expect(draft.sets.map((s) => s.templateItemId)).toEqual([null, null]);
    expect(draft.sets[0].values.weight).toBe(50);
    expect(draft.sets[0].hint).toBe("Target: 10 × 50 lb each");
    expect(draft.sets[0].note).toBe("Pause low");
    expect(draft.sets[1].implements).toBe(1);
    expect(workoutPayload({ ...draft, sets: draft.sets.map((s) => ({ ...s, done: true })) }).template_id).toBeNull();
  });

  it("pre-fills from last time and shows where the numbers came from", () => {
    const draft = draftFromPrefill(template, prefill, "lb", new Date(2026, 9, 9, 7, 30));
    expect(draft.sets[0].values.weight).toBe(45);
    expect(draft.sets[0].hint).toMatch(/^Last time \(.+\): 10 × 45 lb each$/);
    expect(draft.sets[1].values.duration).toBe("0:30");
    expect(draft.sets[1].hint).toBe("Target: 0:30");
    // And short enough for a column, the weight in the set's own unit.
    expect(draft.sets[0].previous).toEqual({
      kind: "last",
      text: "45 × 10",
      on: "2026-10-05",
      rir: 3,
      weight: 45,
    });
    expect(draft.sets[1].previous).toEqual({
      kind: "target",
      text: "0:30",
      on: null,
      rir: null,
      rpe: null,
      feel: null,
      weight: null,
    });
    expect(draft.sets.every((s) => !s.done)).toBe(true);
  });

  it("saves only the sets marked done, with local date, start time and duration", () => {
    const start = new Date(2026, 9, 9, 7, 30, 0);
    const draft = draftFromPrefill(template, prefill, "lb", start);
    draft.sets[0].done = true;
    draft.sets[0].values.reps = 11;
    draft.sets[0].rir = 1;
    const payload = workoutPayload(draft, new Date(2026, 9, 9, 8, 25, 0));
    expect(payload.date).toBe("2026-10-09");
    expect(payload.start_time).toBe("07:30:00");
    expect(payload.duration_s).toBe(55 * 60);
    expect(payload.sets).toHaveLength(1);
    expect(payload.sets[0]).toMatchObject({
      exercise_id: "ex-bench",
      template_item_id: "item-1",
      reps: 11,
      load_unit: "lb",
      implements: 2,
      rir: 1,
    });
    expect(payload.sets[0].load_kg).toBeCloseTo(20.41, 2);
  });

  it("ends at the first Finish when the save is tried again later", () => {
    const draft = draftFromPrefill(template, prefill, "lb", new Date(2026, 9, 9, 7, 30));
    draft.finishedAt = new Date(2026, 9, 9, 8, 20).toISOString();
    // Saved hours later, once the phone is back online.
    const payload = workoutPayload(draft, new Date(2026, 9, 9, 11, 5));
    expect(payload.duration_s).toBe(50 * 60);
  });

  it("leaves paused time out of its length, even when finished while paused", () => {
    let draft = draftFromPrefill(template, prefill, "lb", new Date(2026, 9, 9, 7, 30));
    draft = togglePause(draft, new Date(2026, 9, 9, 7, 40));
    draft = togglePause(draft, new Date(2026, 9, 9, 7, 55));
    expect(workoutPayload(draft, new Date(2026, 9, 9, 8, 30)).duration_s).toBe(45 * 60);
    // Paused again at 8:20, and finished at 8:30 without carrying on.
    draft = togglePause(draft, new Date(2026, 9, 9, 8, 20));
    expect(workoutPayload(draft, new Date(2026, 9, 9, 8, 30)).duration_s).toBe(35 * 60);
  });

  it("rates a set by RPE or feel as well as by reps left", () => {
    const draft = draftFromPrefill(template, prefill, "lb", new Date(2026, 9, 9, 7, 30));
    draft.sets[0] = { ...draft.sets[0], done: true, rir: null, rpe: 8.5 };
    draft.sets[1] = { ...draft.sets[1], done: true, values: { ...draft.sets[1].values, duration: "0:40" }, feel: "hard" };
    const [bench, plank] = workoutPayload(draft).sets;
    expect([bench.rir, bench.rpe, bench.feel]).toEqual([null, 8.5, null]);
    expect([plank.rir, plank.rpe, plank.feel]).toEqual([null, null, "hard"]);
  });

  it("shows sets in runs of one exercise, keeping a superset's order", () => {
    const draft = draftFromPrefill(template, [prefill[0], prefill[0], prefill[1], prefill[0]], "kg");
    const runs = setRuns(draft.sets);
    expect(runs.map((r) => [r.exercise.id, r.start, r.sets.length])).toEqual([
      ["ex-bench", 0, 2],
      ["ex-hang", 2, 1],
      ["ex-bench", 3, 1],
    ]);
  });

  it("shows a template's note once for its exercise's sets, and doesn't save it with them", () => {
    const cue = { ...prefill[0], notes: "Elbows at 45°. https://youtu.be/abcdefghijk" };
    const draft = draftFromPrefill(template, [cue, prefill[0], cue, prefill[1]], "kg");
    const [benches, hang] = setRuns(draft.sets);
    expect(runNote(benches.sets)).toBe("Elbows at 45°. https://youtu.be/abcdefghijk");
    expect(runNote(hang.sets)).toBeNull();
    draft.sets[0].done = true;
    expect(workoutPayload(draft).sets[0]).not.toHaveProperty("notes", cue.notes);
  });
});
