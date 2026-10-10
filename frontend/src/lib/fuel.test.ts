import { describe, expect, it } from "vitest";
import { formatMinute, fuelFacts, fuelName, parseMinute } from "./fuel";

describe("fuel", () => {
  it("names a product by brand, name and flavour", () => {
    expect(fuelName({ brand: "Trailfuel", name: "Energy gel", flavor: "Ginger" })).toBe(
      "Trailfuel Energy gel · Ginger",
    );
    expect(fuelName({ brand: null, name: "Banana", flavor: null })).toBe("Banana");
  });

  it("lists what a serving contains, skipping what isn't known and caffeine-free", () => {
    expect(fuelFacts({ carbs_g: 25, sodium_mg: 50, caffeine_mg: 0, calories: 100 })).toBe(
      "25 g carbs · 50 mg sodium · 100 kcal",
    );
    expect(fuelFacts({ carbs_g: 22.25, sodium_mg: null, caffeine_mg: 75, calories: null })).toBe(
      "22.3 g carbs · 75 mg caffeine",
    );
  });
});

describe("minutes into an activity", () => {
  it("reads minutes or hours and minutes, and writes them back", () => {
    expect(parseMinute("45")).toBe(45);
    expect(parseMinute("1:05")).toBe(65);
    expect(parseMinute(" ")).toBeNull();
    expect(parseMinute("1:75")).toBeNull();
    expect(formatMinute(45)).toBe("0:45");
    expect(formatMinute(125)).toBe("2:05");
  });
});
