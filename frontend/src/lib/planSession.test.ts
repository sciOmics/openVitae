import { describe, expect, it } from "vitest";
import type { SessionPlan } from "../api/client";
import { elapsedSeconds, planSessionPayload, type PlanSession } from "./planSession";

const plan = {
  id: "p",
  name: "Collar tie",
  discipline: "bjj",
  items: [
    { id: "a", block: "warmup", technique_id: null, title: "Pummeling", minutes: 10, notes: null },
    { id: "b", block: "technique", technique_id: "t", title: null, minutes: 20, notes: null },
    { id: "c", block: "rolling", technique_id: null, title: "Rounds", minutes: 30, notes: null },
  ],
} as unknown as SessionPlan;

const session: PlanSession = {
  planId: "p",
  activityId: "act",
  startedAt: "2026-12-29T18:00:00Z",
  done: { b: true, a: true },
  notes: { b: "  Hit the snap down twice " },
};

describe("planSessionPayload", () => {
  it("logs the ticked blocks in the plan's order", () => {
    const { activity, covered } = planSessionPayload(plan, session, {
      date: "2026-12-29",
      startTime: "13:00:00",
      minutes: 75,
      rpe: null,
      notes: "",
    });
    expect(activity).toMatchObject({ id: "act", type: "bjj", title: "Collar tie", duration_s: 4500, notes: null });
    expect(covered).toEqual([
      { block: "warmup", technique_id: null, plan_item_id: "a", title: "Pummeling", notes: null },
      { block: "technique", technique_id: "t", plan_item_id: "b", title: null, notes: "Hit the snap down twice" },
    ]);
  });

  it("caps the time on the mat at 12 hours", () => {
    expect(elapsedSeconds(session, new Date("2026-12-29T19:30:00Z"))).toBe(5400);
    expect(elapsedSeconds(session, new Date("2026-12-31T00:00:00Z"))).toBe(12 * 3600);
  });
});
