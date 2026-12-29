import { describe, expect, it } from "vitest";
import {
  addDays,
  formatAgo,
  formatSpan,
  formatWeekLabel,
  formatWeekRange,
  todayIso,
  weekDays,
  weekdayIndex,
  weekStartOf,
} from "./dates";

describe("dates", () => {
  it("adds days across month and year ends", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-08", -7)).toBe("2026-03-01");
  });

  it("finds the start of the week", () => {
    // 2026-10-04 is a Sunday.
    expect(weekStartOf("2026-10-04", "monday")).toBe("2026-09-28");
    expect(weekStartOf("2026-10-04", "sunday")).toBe("2026-10-04");
    expect(weekStartOf("2026-10-05", "monday")).toBe("2026-10-05");
  });

  it("labels recent weeks in words", () => {
    const today = "2026-10-09";
    expect(formatWeekLabel("2026-10-05", "monday", today)).toBe("This week");
    expect(formatWeekLabel("2026-09-28", "monday", today)).toBe("Last week");
    expect(formatWeekLabel("2026-10-12", "monday", today)).toBe("Next week");
    expect(formatWeekLabel("2026-09-21", "monday", today)).toMatch(/^Week of /);
  });

  it("spells out a week's span, naming the month again when it changes", () => {
    expect(formatWeekRange("2026-10-05")).toMatch(/^\S+ 5 – 11$/);
    expect(formatWeekRange("2026-09-28")).toMatch(/^\S+ 28 – \S+ 4$/);
    expect(weekDays("2026-09-28")).toEqual([
      "2026-09-28",
      "2026-09-29",
      "2026-09-30",
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
      "2026-10-04",
    ]);
  });

  it("numbers weekdays from Monday", () => {
    expect(["2026-10-05", "2026-10-06", "2026-10-11"].map(weekdayIndex)).toEqual([0, 1, 6]);
  });

  it("uses the device's local date for today", () => {
    expect(todayIso(new Date(2026, 9, 9, 23, 30))).toBe("2026-10-09");
  });
});

describe("formatAgo", () => {
  const now = new Date("2026-10-09T12:00:00Z");
  it("says how long ago, then the date", () => {
    expect(formatAgo("2026-10-09T11:59:40Z", now)).toBe("just now");
    expect(formatAgo("2026-10-09T11:35:00Z", now)).toBe("25 min ago");
    expect(formatAgo("2026-10-09T08:50:00Z", now)).toBe("3 h ago");
    expect(formatAgo("2026-10-07T08:00:00Z", now)).toMatch(/Oct\s*7|7\s*Oct/);
  });
});


describe("formatSpan", () => {
  it("counts days, then weeks, months and years", () => {
    expect(formatSpan("2026-10-09", "2026-10-09")).toBe("today");
    expect(formatSpan("2026-10-08", "2026-10-09")).toBe("1 day");
    expect(formatSpan("2026-09-30", "2026-10-09")).toBe("9 days");
    expect(formatSpan("2026-09-16", "2026-10-09")).toBe("3 weeks");
    expect(formatSpan("2026-03-10", "2026-10-09")).toBe("6 months");
    expect(formatSpan("2025-10-09", "2026-10-09")).toBe("1 year");
    expect(formatSpan("2024-07-01", "2026-10-09")).toBe("2 years 3 months");
  });
});
