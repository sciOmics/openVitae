import { describe, expect, it } from "vitest";
import type { RaceBlock } from "../api/client";
import { taperText, weekNumber } from "./raceBlock";

const week = (week_start: string) => ({
  week_start,
  long_run_m: null,
  long_run_s: null,
  time_on_feet_s: 0,
  climb_m: 0,
  back_to_backs: 0,
  planned_long_run_m: null,
  planned_long_run_s: null,
  taper: false,
});

const BLOCK: RaceBlock = {
  race_id: "r",
  start: "2027-03-01",
  taper_start: "2027-03-14",
  taper_days: 14,
  days_until: 20,
  weeks: ["2027-03-01", "2027-03-08", "2027-03-15", "2027-03-22"].map(week),
};

describe("the race block", () => {
  it("counts down to the taper, then to race day", () => {
    expect(taperText(BLOCK, "2027-03-08")).toMatch(/^Taper starts in 6 days, on Sun, Mar 14: the last 14 days ease off\.$/);
    expect(taperText({ ...BLOCK, days_until: 1 }, "2027-03-27")).toBe("Tapering: 1 day to race day. Keep it short and sharp.");
    expect(taperText({ ...BLOCK, days_until: 0 }, "2027-03-28")).toBe("Race day.");
  });

  it("knows which week of the build-up it is", () => {
    expect(weekNumber(BLOCK, "2027-03-10")).toBe(2);
    expect(weekNumber(BLOCK, "2027-02-27")).toBeNull();
  });
});
