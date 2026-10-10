import { describe, expect, it } from "vitest";
import type { Activity, PlannedWorkout, Race, ScheduleSlot, WorkoutTemplate } from "../api/client";
import {
  describeTarget,
  formatCountdown,
  nextRace,
  repeatWeekly,
  scheduledFor,
  slotName,
  suggestedTemplate,
  weeklyTotals,
} from "./planning";

function planned(fields: Partial<PlannedWorkout>): PlannedWorkout {
  return {
    id: "p",
    plan_id: null,
    date: "2026-10-05",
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

const activity = (fields: Partial<Activity>) => ({ type: "run", distance_m: null, ...fields }) as Activity;

describe("planned workouts", () => {
  it("describes targets in the preferred unit", () => {
    expect(describeTarget(planned({ target_distance_m: 16_000, target_duration_s: 5400 }), "km")).toBe(
      "16.0 km · 1:30:00",
    );
    expect(describeTarget(planned({ target_distance_m: 16_093.44 }), "mi")).toBe("10.0 mi");
    expect(describeTarget(planned({}), "km")).toBeNull();
  });

  it("totals planned and actual running distance per week, including empty weeks", () => {
    const weeks = weeklyTotals(
      [
        planned({ date: "2026-10-05", target_distance_m: 8000, status: "completed" }),
        planned({ date: "2026-10-07", target_distance_m: 12_000, status: "missed" }),
        planned({ date: "2026-10-08", type: "strength", status: "completed" }),
        planned({ date: "2026-10-19", target_distance_m: 20_000 }),
      ],
      [
        activity({ date: "2026-10-05", distance_m: 8400 }),
        activity({ date: "2026-10-06", type: "trail_run", distance_m: 5000 }), // unplanned
        activity({ date: "2026-10-06", type: "bike", distance_m: 30_000 }), // not running
      ],
      "2026-10-05",
      "2026-10-25",
      "monday",
    );
    expect(weeks.map((w) => [w.start, w.plannedM, w.actualM, w.done, w.total])).toEqual([
      ["2026-10-05", 20_000, 13_400, 2, 3],
      ["2026-10-12", 0, 0, 0, 0],
      ["2026-10-19", 20_000, 0, 0, 1],
    ]);
  });

  it("repeats a workout on the same weekday", () => {
    const item = { date: "2026-10-27", type: "run", time_of_day: "any" as const };
    expect(repeatWeekly(item, 3).map((i) => i.date)).toEqual([
      "2026-10-27",
      "2026-11-03",
      "2026-11-10",
    ]);
    expect(repeatWeekly(item, 0)).toHaveLength(1);
  });
});

describe("races", () => {
  it("counts down in days", () => {
    expect([0, 1, -1, 23, -12].map(formatCountdown)).toEqual([
      "Today",
      "Tomorrow",
      "Yesterday",
      "In 23 days",
      "12 days ago",
    ]);
  });

  it("picks the next race you're registered for over one you're only considering", () => {
    const race = (name: string, days_until: number, status: Race["status"]) =>
      ({ name, days_until, status }) as Race;
    const races = [
      race("Spring Half", -40, "completed"),
      race("Trail 25K", 20, "interested"),
      race("City Marathon", 60, "registered"),
    ];
    expect(nextRace(races)?.name).toBe("City Marathon");
    expect(nextRace(races.slice(0, 2))?.name).toBe("Trail 25K");
    expect(nextRace(races.slice(0, 1))).toBeUndefined();
  });
});

function slot(fields: Partial<ScheduleSlot>): ScheduleSlot {
  return {
    id: "s",
    weekday: 0,
    time_of_day: "any",
    type: "run",
    title: null,
    template_id: null,
    rotation_group: null,
    target_distance_m: null,
    target_duration_s: null,
    notes: null,
    ...fields,
  };
}

describe("weekly schedule", () => {
  // 2026-10-06 is a Tuesday (weekday 1).
  const tuesday = "2026-10-06";
  const lift = slot({ id: "lift", weekday: 1, type: "strength", rotation_group: "Upper" });
  const easy = slot({ id: "easy", weekday: 1, type: "run" });
  const yoga = slot({ id: "yoga", weekday: 3, type: "yoga" });

  it("suggests the day's slots that the plan doesn't already cover", () => {
    const slots = [lift, easy, yoga];
    expect(scheduledFor(tuesday, slots, [], []).map((e) => e.slot.id)).toEqual(["lift", "easy"]);
    // A planned trail run covers the scheduled run; a skipped one does too.
    const plannedRun = planned({ date: tuesday, type: "trail_run", status: "skipped" });
    expect(scheduledFor(tuesday, slots, [plannedRun], []).map((e) => e.slot.id)).toEqual(["lift"]);
    // Planned workouts on other days don't.
    expect(scheduledFor(tuesday, slots, [planned({ date: "2026-10-07" })], [])).toHaveLength(2);
  });

  it("pairs a slot with the unplanned activity that fulfilled it", () => {
    const run = activity({ id: "a1", date: tuesday, type: "treadmill_run" });
    const other = activity({ id: "a2", date: tuesday, type: "bike" });
    const entries = scheduledFor(tuesday, [lift, easy], [], [run, other]);
    expect(entries.map((e) => [e.slot.id, e.activity?.id ?? null])).toEqual([
      ["lift", null],
      ["easy", "a1"],
    ]);
  });

  it("suggests the next template in the slot's rotation", () => {
    const template = (id: string, rotation_group: string | null, up_next: boolean) =>
      ({ id, name: id, rotation_group, up_next, archived: false }) as WorkoutTemplate;
    const templates = [template("Upper A", "Upper", false), template("Upper B", "upper", true)];
    expect(suggestedTemplate(lift, templates)?.id).toBe("Upper B");
    expect(suggestedTemplate({ template_id: "Upper A", rotation_group: null }, templates)?.id).toBe("Upper A");
    expect(suggestedTemplate(easy, templates)).toBeUndefined();
  });

  it("names a slot by its title, template, rotation or type", () => {
    const lookup = {
      types: new Map([["yoga", { key: "yoga", name: "Yoga" }]]),
      templates: new Map(),
    } as unknown as Parameters<typeof slotName>[1];
    expect(slotName(lift, lookup)).toBe("Upper rotation");
    expect(slotName(yoga, lookup)).toBe("Yoga");
    expect(slotName({ ...yoga, title: "Flow" }, lookup)).toBe("Flow");
  });
});
