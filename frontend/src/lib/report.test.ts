import { describe, expect, it } from "vitest";
import { compareWithUsual } from "./report";

const km = (metres: number) => `${(metres / 1000).toFixed(1)} km`;

describe("compareWithUsual", () => {
  it("gives the change in percent, with its tone", () => {
    expect(compareWithUsual(15_000, 12_000, "none", km)).toEqual({
      text: "+25% on your usual 12.0 km",
      tone: "neutral",
    });
    expect(compareWithUsual(44, 50, "up", String)).toEqual({
      text: "−12% on your usual 50",
      tone: "warning",
    });
    expect(compareWithUsual(48, 52, "down", String)?.tone).toBe("good");
  });

  it("calls small changes usual and handles missing history", () => {
    expect(compareWithUsual(51, 50, "up", String)?.text).toBe("about your usual 50");
    expect(compareWithUsual(10, null, "up", String)).toBeNull();
    expect(compareWithUsual(3, 0, "none", String)?.text).toBe("nothing the weeks before");
    expect(compareWithUsual(0, 0, "none", String)).toBeNull();
  });
});
