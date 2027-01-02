import { describe, expect, it } from "vitest";
import type { Technique, TechniqueSystem } from "../api/client";
import { drillPayload, systemSummary } from "./techniqueSystems";

const byId = new Map([
  ["g", { id: "g", name: "Closed guard" } as Technique],
  ["a", { id: "a", name: "Armbar" } as Technique],
]);

const system = {
  id: "s",
  name: "Closed guard attack chain",
  discipline: "bjj",
  start_id: "g",
  start_title: null,
  steps: [
    { id: "1", technique_id: "a", title: null, reaction: null, notes: null },
    { id: "2", technique_id: null, title: "Triangle", reaction: "They pull the elbow free", notes: null },
  ],
  times_drilled: 0,
  last_drilled: null,
} as unknown as TechniqueSystem;

describe("systemSummary", () => {
  it("says where it starts, how long it is and when it was drilled", () => {
    expect(systemSummary(system, byId)).toBe("From closed guard · 2 techniques · not drilled yet");
    expect(systemSummary({ ...system, start_id: null, times_drilled: 3, last_drilled: "2026-12-27" }, byId)).toMatch(
      /^2 techniques · drilled 3×, last /,
    );
  });
});

describe("drillPayload", () => {
  it("logs every step as drilled, linked to the system", () => {
    const { activity, covered } = drillPayload(system, { date: "2027-01-02", minutes: 20, rpe: 6, notes: " Smooth " }, "act");
    expect(activity).toMatchObject({
      id: "act",
      type: "bjj",
      title: "Closed guard attack chain",
      duration_s: 1200,
      rpe: 6,
      notes: "Smooth",
      extra: { drilling_s: 1200 },
    });
    expect(covered).toEqual([
      { block: "drill", technique_id: "a", system_step_id: "1", title: null, notes: null },
      { block: "drill", technique_id: null, system_step_id: "2", title: "Triangle", notes: null },
    ]);
  });
});
