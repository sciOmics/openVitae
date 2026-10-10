import { describe, expect, it } from "vitest";
import {
  maxHeartRate,
  paceSeries,
  routePath,
  smoothedSpeed,
  speedSeries,
  splits,
  timeInZones,
  type Columns,
} from "./streams";

/** A steady run: one sample a second at ``speed`` m/s, heart rate rising one beat a minute. */
function run(seconds: number, speed = 3): Columns {
  const t = Array.from({ length: seconds + 1 }, (_, i) => i);
  return {
    t,
    dist: t.map((i) => i * speed),
    hr: t.map((i) => 140 + Math.floor(i / 60)),
    alt: t.map((i) => 100 + (i < seconds / 2 ? i / 10 : (seconds - i) / 10)),
    lat: t.map((i) => -41.29 + (i * speed) / 111_195),
    lon: t.map(() => 174.78),
  };
}

describe("speed and pace", () => {
  it("smooths speed from distance and marks stops", () => {
    const columns = run(120);
    // Stopped for the last 30 seconds.
    columns.dist = columns.dist.map((d, i) => (i > 90 ? 270 : d));
    const speeds = smoothedSpeed(columns);
    expect(speeds[40]).toBeCloseTo(3);
    expect(speeds[115]).toBeNull();
    expect(paceSeries(columns, "km")[40]).toBeCloseTo(1000 / 3);
    expect(speedSeries(columns, "mi")[40]).toBeCloseTo((3 * 3600) / 1609.344);
  });

  it("has no speed without distances", () => {
    expect(smoothedSpeed({ t: [0, 1, 2], hr: [120, 121, 122] })).toEqual([null, null, null]);
  });
});

describe("splits", () => {
  it("splits whole kilometres and keeps the remainder", () => {
    const result = splits(run(1100), "km"); // 3.3 km at 3 m/s
    expect(result.map((s) => s.number)).toEqual([1, 2, 3, 4]);
    expect(result[0].seconds).toBeCloseTo(1000 / 3);
    expect(result[0].paceSPerKm).toBeCloseTo(1000 / 3);
    expect(result[3].distanceM).toBeCloseTo(300);
    expect(result[3].paceSPerKm).toBeCloseTo(1000 / 3);
    expect(result[0].avgHr).toBeGreaterThanOrEqual(140);
    expect(result[1].gainM).toBeGreaterThan(0);
    expect(result[3].lossM).toBeGreaterThan(0);
  });

  it("uses miles when asked and skips a tiny remainder", () => {
    const result = splits(run(1084), "mi"); // 3252 m: two miles and 33 m
    expect(result).toHaveLength(2);
    expect(result[1].distanceM).toBeCloseTo(1609.344);
  });

  it("is empty without distances", () => {
    expect(splits({ t: [0, 1], hr: [100, 101] }, "km")).toEqual([]);
  });
});

describe("heart-rate zones", () => {
  it("adds up the time in each zone", () => {
    const columns: Columns = { t: [0, 60, 120, 180, 240], hr: [90, 130, 150, 175, 175] };
    const zones = timeInZones(columns, 190);
    expect(zones.map((z) => z.low)).toEqual([95, 114, 133, 152, 171]);
    expect(zones.map((z) => z.high)).toEqual([113, 132, 151, 170, null]);
    // 90 bpm is below zone 1; each other sample counts for the 30 s cap.
    expect(zones.map((z) => z.seconds)).toEqual([0, 30, 30, 0, 30]);
  });

  it("takes max heart rate from the profile, or estimates it from age", () => {
    expect(maxHeartRate({ max_hr: 188, birth_date: null }, "2026-10-09")).toEqual({
      bpm: 188,
      estimated: false,
    });
    expect(maxHeartRate({ max_hr: null, birth_date: "1986-10-10" }, "2026-10-09")).toEqual({
      bpm: 181, // 39 until tomorrow: 208 - 27.3, rounded
      estimated: true,
    });
    expect(maxHeartRate({ max_hr: null, birth_date: null }, "2026-10-09")).toBeNull();
  });
});

describe("routePath", () => {
  it("fits the route in the box with north up", () => {
    const path = routePath(run(600), 300, 200)!;
    expect(path.d.startsWith("M")).toBe(true);
    // Heading north: the route ends above where it starts, centred left to right.
    expect(path.end[1]).toBeLessThan(path.start[1]);
    expect(path.start[0]).toBeCloseTo(150);
    expect(path.start[1]).toBeCloseTo(188);
    expect(path.end[1]).toBeCloseTo(12);
  });

  it("needs two positions", () => {
    expect(routePath({ t: [0], lat: [1], lon: [2] }, 100, 100)).toBeNull();
    expect(routePath({ t: [0, 1], hr: [1, 2] }, 100, 100)).toBeNull();
  });
});
