import { describe, expect, it } from "vitest";
import type { Goal } from "../api/client";
import { describeProjection, describeTarget, formatGoalValue, goalStatus } from "./goals";

function goal(fields: Partial<Goal>): Goal {
  return {
    id: "g",
    title: "A goal",
    kind: "metric",
    metric: null,
    direction: null,
    distance_m: null,
    exercise_id: null,
    race_id: null,
    target_value: null,
    start_date: "2026-09-01",
    target_date: null,
    done_on: null,
    archived: false,
    notes: null,
    current: null,
    start_value: null,
    as_of: null,
    fraction: null,
    achieved_on: null,
    days_left: null,
    projected_on: null,
    ...fields,
  };
}

const metric = { distance: "km", mass: "lb", lifting: "lb" } as const;

describe("goals", () => {
  it("describes each kind of target in the preferred units", () => {
    const fat = goal({ metric: "body_fat", direction: "at_most", target_value: 24.7 });
    expect(describeTarget(fat, metric)).toBe("At most 24.7%");
    const weight = goal({ metric: "body_weight", direction: "at_least", target_value: 72.3 });
    expect(describeTarget(weight, metric)).toBe("At least 159.4 lb");
    const run = goal({ kind: "run", distance_m: 10_000, target_value: 3000 });
    expect(describeTarget(run, metric)).toBe("10.0 km in 50:00");
    expect(describeTarget(run, { ...metric, distance: "mi" })).toBe("6.2 mi in 50:00");
    const lift = goal({ kind: "lift", target_value: 27.2155 });
    expect(describeTarget(lift, metric)).toBe("Estimated 1RM of 60 lb");
    expect(describeTarget(goal({ kind: "completion" }), metric)).toBeNull();
  });

  it("formats progress values in the goal's measure", () => {
    expect(formatGoalValue(goal({ kind: "run" }), 2952, metric)).toBe("49:12");
    expect(formatGoalValue(goal({ metric: "resting_hr" }), 51.4, metric)).toBe("51 bpm");
  });

  it("says where a goal stands against its date", () => {
    const today = "2026-10-09";
    expect(goalStatus(goal({ achieved_on: "2026-10-04", days_left: 20 }), today)?.label).toBe(
      "Achieved Sun, Oct 4",
    );
    expect(goalStatus(goal({ days_left: 0 }), today)?.label).toBe("Due today");
    expect(goalStatus(goal({ days_left: 1 }), today)?.label).toBe("1 day left");
    expect(goalStatus(goal({ days_left: -3 }), today)?.label).toBe("3 days overdue");
    expect(goalStatus(goal({}), today)).toBeNull();
  });
});

describe("describeProjection", () => {
  it("compares the projected day with the deadline", () => {
    const today = "2026-10-09";
    expect(describeProjection(goal({ projected_on: "2026-11-28" }), today)).toEqual({
      text: "At this rate, around Sat, Nov 28",
      tone: "neutral",
    });
    const early = goal({ projected_on: "2026-11-28", target_date: "2026-12-31" });
    expect(describeProjection(early, today)?.text).toMatch(/before your deadline$/);
    const late = goal({ projected_on: "2027-01-14", target_date: "2026-12-31" });
    expect(describeProjection(late, today)?.tone).toBe("warning");
    expect(describeProjection(goal({}), today)).toBeNull();
  });
});

