import { describe, expect, it } from "vitest";
import { describeGarminStatus, describeLoadRatio, describeRecovery } from "./insights";

describe("describeLoadRatio", () => {
  it("puts the ratio into words", () => {
    expect(describeLoadRatio(null)).toBeNull();
    expect(describeLoadRatio(0.6)?.label).toBe("Lighter than usual");
    expect(describeLoadRatio(1.05)).toEqual({ label: "In your usual range", tone: "good" });
    expect(describeLoadRatio(1.4)?.tone).toBe("warning");
    expect(describeLoadRatio(1.8)?.label).toMatch(/sharp rise/);
  });
});

describe("describeRecovery", () => {
  const point = { date: "2026-09-30", value: 41, average_7d: 42, normal_low: 45, normal_high: 55 };

  it("warns when HRV is low or resting heart rate is high", () => {
    expect(describeRecovery(point, "up", "ms")).toEqual({
      text: "7-day average 42 ms, below your normal range (45–55 ms)",
      tone: "warning",
    });
    expect(describeRecovery({ ...point, average_7d: 58 }, "down", "bpm")?.tone).toBe("warning");
    expect(describeRecovery({ ...point, average_7d: 58 }, "up", "ms")?.tone).toBe("neutral");
    expect(describeRecovery({ ...point, average_7d: 50 }, "up", "ms")?.tone).toBe("good");
  });

  it("says when there's no normal range yet", () => {
    const early = { ...point, normal_low: null, normal_high: null };
    expect(describeRecovery(early, "up", "ms")?.text).toMatch(/two weeks/);
    expect(describeRecovery(undefined, "up", "ms")).toBeNull();
  });
});

describe("describeGarminStatus", () => {
  it("names Garmin's statuses and says what they mean", () => {
    expect(describeGarminStatus("productive")).toBe("Productive: fitness is rising");
    expect(describeGarminStatus("overreaching")).toBe("Overreaching: too much load");
  });

  it("capitalises one it doesn't know", () => {
    expect(describeGarminStatus("rebuilding")).toBe("Rebuilding");
  });
});
