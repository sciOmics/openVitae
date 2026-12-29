import { describe, expect, it } from "vitest";
import type { Activity, PlannedWorkout, ScheduleSlot, WorkoutTemplate } from "../api/client";
import { clashWarnings, findClashes, isKeyRun, legTemplate, planSessions } from "./clashes";

const TODAY = "2026-10-05"; // a Monday

function planned(fields: Partial<PlannedWorkout>): PlannedWorkout {
  return {
    id: "p",
    plan_id: null,
    date: TODAY,
    time_of_day: "any",
    type: "run",
    title: null,
    template_id: null,
    target_distance_m: null,
    target_duration_s: null,
    notes: null,
    tags: [],
    manual_status: null,
    status: "planned",
    activity: null,
    ...fields,
  };
}

function template(name: string, categories: string[], lastEffort: number | null): WorkoutTemplate {
  return {
    id: name,
    name,
    activity_type: "strength",
    rotation_group: null,
    notes: null,
    archived: false,
    last_done_on: null,
    last_effort: lastEffort,
    up_next: false,
    items: categories.map((category, n) => ({ id: `${name}-${n}`, position: n, exercise: { category } })),
  } as WorkoutTemplate;
}

const LOWER = template("Lower", ["legs", "legs", "legs", "core"], 8);
const UPPER = template("Upper", ["push", "pull", "push", "legs"], 9);

function warnings(
  plan: PlannedWorkout[],
  more: { activities?: Activity[]; slots?: ScheduleSlot[]; templates?: WorkoutTemplate[] } = {},
) {
  const days = ["2026-10-04", "2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08"];
  const sessions = planSessions({
    days,
    planned: plan,
    activities: more.activities ?? [],
    slots: more.slots ?? [],
    templates: more.templates ?? [LOWER, UPPER],
    name: ({ planned: p, slot, template: t, activity }) =>
      p?.title ?? t?.name ?? slot?.title ?? activity?.title ?? "Workout",
    today: TODAY,
  });
  return clashWarnings(findClashes(sessions));
}

describe("what the clash check looks at", () => {
  it("knows a key run by its tags first, then its title", () => {
    expect(isKeyRun("run", "Long run")).toBe(true);
    expect(isKeyRun("trail_run", null, ["Race"])).toBe(true);
    expect(isKeyRun("run", "Intervals", ["Easy"])).toBe(false);
    expect(isKeyRun("run", "Tempo")).toBe(false);
    expect(isKeyRun("run", "Long run", ["Recovery week"])).toBe(true);
    expect(isKeyRun("ride", "Long ride")).toBe(false);
  });

  it("calls a template a leg day when half its sets or more are legs", () => {
    expect(legTemplate(LOWER)).toBe(true);
    expect(legTemplate(UPPER)).toBe(false);
    expect(legTemplate(undefined)).toBe(false);
  });
});

describe("heavy legs before a key run", () => {
  it("flags a hard leg day the day before a long run, on both", () => {
    const result = warnings([
      planned({ id: "legs", date: "2026-10-06", type: "strength", title: "Lower", template_id: "Lower" }),
      planned({ id: "long", date: "2026-10-07", title: "Long run" }),
    ]);
    expect(result.get("long")).toBe("Heavy legs the day before: Lower, effort 8 last time");
    expect(result.get("legs")).toBe("Heavy legs the day before Long run");
  });

  it("leaves easy leg days, upper-body days and two days' gap alone", () => {
    const easyLower = template("Lower", ["legs", "legs"], 6);
    expect(
      warnings(
        [
          planned({ id: "legs", date: "2026-10-06", type: "strength", template_id: "Lower" }),
          planned({ id: "long", date: "2026-10-07", title: "Long run" }),
        ],
        { templates: [easyLower] },
      ).size,
    ).toBe(0);
    expect(
      warnings([
        planned({ id: "upper", date: "2026-10-06", type: "strength", template_id: "Upper" }),
        planned({ id: "legs", date: "2026-10-05", type: "strength", template_id: "Lower" }),
        planned({ id: "long", date: "2026-10-07", title: "Long run" }),
      ]).size,
    ).toBe(0);
  });

  it("counts the same day only with the legs in the morning and the run in the evening", () => {
    const legs = { id: "legs", date: "2026-10-06", type: "strength", template_id: "Lower" };
    const run = { id: "run", date: "2026-10-06", title: "Intervals" };
    const morning = warnings([
      planned({ ...legs, time_of_day: "morning" }),
      planned({ ...run, time_of_day: "evening" }),
    ]);
    expect(morning.get("run")).toBe("Heavy legs that morning: Lower, effort 8 last time");
    expect(morning.get("legs")).toBe("Heavy legs the morning of Intervals");
    expect(warnings([planned({ ...legs, time_of_day: "evening" }), planned({ ...run, time_of_day: "morning" })]).size).toBe(0);
  });

  it("uses a logged session's own effort and its sets", () => {
    const logged = {
      id: "done",
      type: "strength",
      title: "Leg day",
      date: TODAY,
      start_time: "18:00",
      rpe: 9,
      set_count: 10,
      leg_sets: 8,
    } as Activity;
    const result = warnings([planned({ id: "long", date: "2026-10-06", title: "Long run" })], {
      activities: [logged],
    });
    expect(result.get("long")).toBe("Heavy legs the day before: Leg day, effort 9");
    // Done already: nothing to change on its row.
    expect(result.has("done")).toBe(false);
  });

  it("reads the weekly schedule on days the plan leaves open", () => {
    const slots = [
      { id: "s1", weekday: 1, time_of_day: "any", type: "strength", title: null, template_id: "Lower", rotation_group: null },
      { id: "s2", weekday: 2, time_of_day: "any", type: "run", title: "Long run", template_id: null, rotation_group: null },
    ] as ScheduleSlot[];
    const result = warnings([], { slots });
    expect(result.get("slot:s2:2026-10-07")).toMatch(/^Heavy legs the day before: Lower/);
    expect(result.get("slot:s1:2026-10-06")).toBe("Heavy legs the day before Long run");
  });

  it("only flags runs still to come", () => {
    const result = warnings([
      planned({ id: "legs", date: "2026-10-03", type: "strength", template_id: "Lower", status: "missed" }),
      planned({ id: "long", date: "2026-10-04", title: "Long run", status: "missed" }),
    ]);
    expect(result.size).toBe(0);
  });
});
