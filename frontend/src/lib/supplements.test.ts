import { describe, expect, it } from "vitest";
import { formatDose } from "./supplements";

describe("formatDose", () => {
  it.each([
    [5, "g", "5 g"],
    [1, "scoop", "1 scoop"],
    [2, "scoop", "2 scoops"],
    [1000, "IU", "1000 IU"],
    [0.5, "capsule", "0.5 capsules"],
    [2.333, "ml", "2.33 ml"],
    [3, "servings", "3 servings"],
  ])("%s %s -> %s", (amount, unit, expected) => {
    expect(formatDose(amount, unit)).toBe(expected);
  });
});
