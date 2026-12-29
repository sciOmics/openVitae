import { describe, expect, it } from "vitest";
import { describeDecoupling, zoneSplit } from "./running";

describe("describeDecoupling", () => {
  it("says what the drift means", () => {
    expect(describeDecoupling(3.2)).toEqual({ text: "3.2%: pace held at the same effort", tone: "good" });
    expect(describeDecoupling(7)).toMatchObject({ tone: "neutral" });
    expect(describeDecoupling(13).tone).toBe("warning");
  });
});

describe("zoneSplit", () => {
  it("gives the shares of easy, moderate and hard", () => {
    const weeks = [
      { easy_s: 3000, moderate_s: 300, hard_s: 300 },
      { easy_s: 1800, moderate_s: 0, hard_s: 600 },
    ];
    expect(zoneSplit(weeks)).toEqual({ easy: 80, moderate: 5, hard: 15 });
    expect(zoneSplit([{ easy_s: 0, moderate_s: 0, hard_s: 0 }])).toBeNull();
  });
});

