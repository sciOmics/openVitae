import { describe, expect, it } from "vitest";
import { symptomName, symptomSpan } from "./symptoms";

describe("symptoms", () => {
  it("names a symptom by where and what", () => {
    expect(symptomName({ kind: "pain", body_area: "Left knee" })).toBe("Left knee pain");
    expect(symptomName({ kind: "illness", body_area: null })).toBe("Illness");
  });

  it("counts the days of an ongoing or finished symptom", () => {
    expect(symptomSpan({ ongoing: true, days: 5 })).toBe("Day 5");
    expect(symptomSpan({ ongoing: false, days: 1 })).toBe("1 day");
  });
});
