import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPEC,
  formatValue,
  groupByUnit,
  isSeriesKey,
  joinSeries,
  paramsFromSpec,
  rollingMean,
  seriesDisplay,
  specDates,
  specFromParams,
  splitSeries,
  tableRows,
} from "./charts";

describe("series keys", () => {
  it("accepts metrics and training totals over all, a category or a type", () => {
    expect(isSeriesKey("measurement:hrv")).toBe(true);
    expect(isSeriesKey("training:distance:type:trail_run")).toBe(true);
    expect(isSeriesKey("training:load:category:martial_arts")).toBe(true);
    expect(isSeriesKey("training:speed:all")).toBe(false);
    expect(isSeriesKey("measurement:")).toBe(false);
  });

  it("splits into what and over what, and back", () => {
    expect(splitSeries("measurement:hrv")).toEqual({ what: "measurement:hrv", scope: null });
    expect(splitSeries("training:load:type:bjj")).toEqual({ what: "training:load", scope: "type:bjj" });
    expect(joinSeries("training:load", "category:strength")).toBe("training:load:category:strength");
    expect(joinSeries("measurement:hrv", "type:bjj")).toBe("measurement:hrv");
  });
});

describe("the builder in the address bar", () => {
  it("falls back to defaults for anything missing or wrong", () => {
    expect(specFromParams(new URLSearchParams())).toEqual(DEFAULT_SPEC);
    const odd = new URLSearchParams("s=nonsense&range=7&by=year&avg=3&from=yesterday");
    expect(specFromParams(odd)).toEqual(DEFAULT_SPEC);
  });

  it("keeps up to three series, and round-trips", () => {
    const spec = {
      series: ["measurement:hrv", "training:load:all", "training:distance:type:run"],
      range: "custom" as const,
      start: "2026-01-01",
      end: "2026-06-30",
      bucket: "month" as const,
      smoothing: 28 as const,
    };
    const params = paramsFromSpec(spec);
    params.append("s", "measurement:resting_hr"); // a fourth is ignored
    expect(specFromParams(params)).toEqual(spec);
  });

  it("turns a range into days", () => {
    const today = "2026-10-10";
    expect(specDates({ ...DEFAULT_SPEC, range: "91" }, today)).toEqual({ start: "2026-07-11", end: today });
    expect(specDates({ ...DEFAULT_SPEC, range: "all" }, today).start).toBe("1970-01-01");
    const custom = { ...DEFAULT_SPEC, range: "custom" as const, start: "2026-02-01", end: "2026-03-01" };
    expect(specDates(custom, today)).toEqual({ start: "2026-02-01", end: "2026-03-01" });
  });
});

describe("display", () => {
  const units = { distance: "mi" as const, mass: "lb" as const };
  it("converts training totals to the chosen units", () => {
    const miles = seriesDisplay("training:distance:all", "m", units);
    expect(formatValue(miles.toDisplay(12_874.752), miles)).toBe("8.0 mi");
    const hours = seriesDisplay("training:duration:all", "s", units);
    expect(formatValue(hours.toDisplay(5400), hours)).toBe("1.5 h");
    const climb = seriesDisplay("training:elevation:type:run", "m", units);
    expect(climb.unit).toBe("ft");
    expect(seriesDisplay("training:sessions:all", "sessions", units).unit).toBe("sessions");
  });

  it("shows metrics as the body pages do", () => {
    const weight = seriesDisplay("measurement:body_weight", "kg", units);
    expect(weight.unit).toBe("lb");
    expect(formatValue(weight.toDisplay(50), weight)).toBe("110.2 lb");
    const fat = seriesDisplay("measurement:body_fat", "%", units);
    expect(formatValue(21.25, fat)).toBe("21.3%");
  });

  it("puts series with the same unit on one chart", () => {
    const km = { display: { unit: "km", decimals: 1, toDisplay: (v: number) => v } };
    const ms = { display: { unit: "ms", decimals: 0, toDisplay: (v: number) => v } };
    const other = { ...km };
    expect(groupByUnit([km, ms, other])).toEqual([[km, other], [ms]]);
  });
});

describe("rollingMean", () => {
  it("averages each point with those in the days before it", () => {
    const points = [
      { date: "2026-09-01", value: 10 },
      { date: "2026-09-03", value: 20 },
      { date: "2026-09-08", value: 30 },
    ];
    expect(rollingMean(points, 7)).toEqual([
      { date: "2026-09-01", value: 10 },
      { date: "2026-09-03", value: 15 },
      { date: "2026-09-08", value: 25 }, // Sep 1 is 7 days back: out
    ]);
    expect(rollingMean(points, 0)).toBe(points);
  });

  it("works on weekly totals", () => {
    const weeks = ["2026-09-07", "2026-09-14", "2026-09-21", "2026-09-28", "2026-10-05"].map((date, i) => ({
      date,
      value: (i + 1) * 10,
    }));
    expect(rollingMean(weeks, 28).map((p) => p.value)).toEqual([10, 15, 20, 25, 35]);
  });
});

describe("tableRows", () => {
  it("lines the series up by date, newest first", () => {
    const rows = tableRows([
      { points: [{ date: "2026-09-01", value: 1 }, { date: "2026-09-03", value: 2 }] },
      { points: [{ date: "2026-09-03", value: 9 }] },
    ]);
    expect(rows).toEqual([
      { date: "2026-09-03", values: [2, 9] },
      { date: "2026-09-01", values: [1, null] },
    ]);
  });
});
