import { describe, expect, it } from "vitest";
import {
  celsiusToUnit,
  formatDistance,
  formatDuration,
  formatHoursMinutes,
  formatMass,
  formatPace,
  formatSpeed,
  kgToUnit,
  parseDuration,
  roundTo,
  unitToCelsius,
  unitToKg,
  unitToMetres,
} from "./units";

describe("parseDuration", () => {
  it.each([
    ["52:17", 52 * 60 + 17],
    ["4:05:30", 4 * 3600 + 5 * 60 + 30],
    ["0:59", 59],
    ["45", 45 * 60],
    [" 10:00 ", 600],
    ["90:00", 5400], // minutes may exceed 59 when there's no hours field
    ["52:17.4", 52 * 60 + 17.4],
    // The iPhone number keypad has "." (or ",") but no colon.
    ["52.17", 52 * 60 + 17],
    ["52,17", 52 * 60 + 17],
    ["1.05.30", 3600 + 5 * 60 + 30],
    ["0.45", 45],
  ])("reads %s", (text, seconds) => {
    expect(parseDuration(text)).toBe(seconds);
  });

  it.each([
    "",
    "abc",
    "1:2:3:4",
    "10:75",
    "1:60:00",
    ":30",
    "5:",
    "48.5", // 48:05 or 48:30? Refused, not guessed.
    "52.75",
    "52.",
    ".30",
    "1.2.3.4",
  ])("rejects %j", (text) => {
    expect(parseDuration(text)).toBeNull();
  });

  it("reads a plain number as seconds when asked, for a timed set", () => {
    expect(parseDuration("60", "seconds")).toBe(60);
    expect(parseDuration("1:30", "seconds")).toBe(90);
    expect(parseDuration("1.30", "seconds")).toBe(90);
  });
});

describe("formatting", () => {
  it("formats durations", () => {
    expect(formatDuration(52 * 60 + 17)).toBe("52:17");
    expect(formatDuration(245.5 * 60)).toBe("4:05:30");
    expect(formatDuration(59.6)).toBe("1:00");
    expect(formatHoursMinutes(4 * 3600 + 12 * 60)).toBe("4h 12m");
    expect(formatHoursMinutes(45 * 60)).toBe("45m");
  });

  it("formats distance and pace in either unit", () => {
    expect(formatDistance(42_380, "km")).toBe("42.38 km");
    expect(formatDistance(42_195, "mi")).toBe("26.22 mi");
    expect(formatPace(405, "km")).toBe("6:45 /km");
    expect(formatPace(405, "mi")).toBe("10:52 /mi");
    expect(formatSpeed(10, "km")).toBe("36.0 km/h");
    expect(formatSpeed(10, "mi")).toBe("22.4 mph");
  });

  it("formats mass", () => {
    expect(formatMass(73, "kg")).toBe("73.0 kg");
    expect(formatMass(72.3027, "lb")).toBe("159.4 lb");
  });
});

describe("conversions", () => {
  it("round-trips pounds exactly", () => {
    expect(unitToKg(159.4, "lb")).toBeCloseTo(72.3026, 4);
    expect(roundTo(kgToUnit(unitToKg(159.4, "lb"), "lb"), 1)).toBe(159.4);
    expect(unitToKg(80, "kg")).toBe(80);
  });

  it("converts miles and temperatures", () => {
    expect(unitToMetres(26.2188, "mi")).toBeCloseTo(42_195, 0);
    expect(celsiusToUnit(20, "f")).toBe(68);
    expect(unitToCelsius(68, "f")).toBe(20);
  });
});
