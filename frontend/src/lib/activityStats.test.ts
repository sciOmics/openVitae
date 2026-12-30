import { describe, expect, it } from "vitest";
import type { Activity } from "../api/client";
import { activityStats } from "./activityStats";

const UNITS = { distance: "km", temperature: "c" } as const;

function activity(fields: Partial<Activity>): Activity {
  return {
    id: "a",
    type: "run",
    title: null,
    date: "2026-05-02",
    start_time: null,
    timezone: "UTC",
    start_at: null,
    duration_s: null,
    moving_s: null,
    distance_m: null,
    elevation_gain_m: null,
    elevation_loss_m: null,
    start_altitude_m: null,
    avg_hr: null,
    max_hr: null,
    recovery_hr: null,
    avg_cadence: null,
    calories: null,
    rpe: null,
    temperature_c: null,
    humidity_pct: null,
    location: null,
    terrain: null,
    gear_id: null,
    notes: null,
    extra: {},
    template_id: null,
    source: "manual",
    external_id: null,
    pace_s_per_km: null,
    set_count: 0,
    leg_sets: 0,
    has_stream: false,
    has_route: false,
    created_at: "2026-05-02T08:00:00Z",
    updated_at: "2026-05-02T08:00:00Z",
    ...fields,
  };
}

describe("activityStats", () => {
  it("shows what was recorded, with pace from moving time", () => {
    const stats = activityStats(
      activity({ distance_m: 11_250, duration_s: 3675, moving_s: 3375, avg_hr: 150, avg_cadence: 172 }),
      UNITS,
      false,
    );
    expect(stats).toEqual([
      { label: "Distance", value: "11.25 km" },
      { label: "Moving time", value: "56:15" },
      { label: "Pace", value: "5:00 /km" },
      { label: "Elapsed", value: "1:01:15" },
      { label: "Avg heart rate", value: "150 bpm" },
      { label: "Cadence", value: "172 spm" },
    ]);
  });

  it("shows speed for rides, and no elapsed time without stops", () => {
    const stats = activityStats(
      activity({ type: "bike", distance_m: 34_650, duration_s: 3600, moving_s: 3590, avg_cadence: 85 }),
      UNITS,
      true,
    );
    expect(stats.map((s) => s.value)).toEqual(["34.65 km", "59:50", "34.7 km/h", "85 rpm"]);
  });

  it("is empty for a bare entry", () => {
    expect(activityStats(activity({ type: "yoga" }), UNITS, false)).toEqual([]);
  });
});

describe("climbing", () => {
  it("puts climb and descent in one tile when both are known", () => {
    const both = activityStats(activity({ elevation_gain_m: 104.4, elevation_loss_m: 98.6 }), UNITS, false);
    expect(both).toEqual([{ label: "Climb / descent", value: "104 / 99 m" }]);
    const gainOnly = activityStats(activity({ elevation_gain_m: 50 }), UNITS, false);
    expect(gainOnly).toEqual([{ label: "Climb", value: "50 m" }]);
  });
});

describe("device numbers", () => {
  it("shows the watch's training effect and load", () => {
    const stats = activityStats(
      activity({ extra: { aerobic_effect: 3.2, anaerobic_effect: 1.1, training_load: 112.4 } }),
      UNITS,
      false,
    );
    expect(stats).toEqual([
      { label: "Aerobic effect", value: "3.2" },
      { label: "Anaerobic effect", value: "1.1" },
      { label: "Training load", value: "112" },
    ]);
  });
});

