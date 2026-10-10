import { describe, expect, it } from "vitest";
import { fuelFacts, fuelName } from "./fuel";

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
