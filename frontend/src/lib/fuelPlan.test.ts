import { describe, expect, it } from "vitest";
import { parseRaceTime, planFueling, type PlanProduct } from "./fuelPlan";

const gel = (id: string, carbs: number, caffeine = 0): PlanProduct => ({
  id,
  name: id,
  carbs_g: carbs,
  sodium_mg: 50,
  caffeine_mg: caffeine,
});

describe("planFueling", () => {
  it("spaces servings to keep the carbs an hour", () => {
    const plan = planFueling({ products: [gel("a", 25)], carbsPerHour: 60, firstMinute: 30, caffeineCapMg: null, minutes: 120 });
    // Every 25 minutes, and nothing in the last ten.
    expect(plan.stops.map((s) => s.minute)).toEqual([30, 55, 80, 105]);
    expect([plan.carbs, plan.carbsPerHour, plan.sodiumPerHour]).toEqual([100, 50, 100]);
  });

  it("takes products in turn, and passes over caffeine past the cap", () => {
    const plan = planFueling({
      products: [gel("plain", 20), gel("caffeinated", 20, 40)],
      carbsPerHour: 80,
      firstMinute: 15,
      caffeineCapMg: 80,
      minutes: 150,
    });
    expect(plan.stops.map((s) => s.product.id)).toEqual([
      "plain",
      "caffeinated",
      "plain",
      "caffeinated",
      "plain",
      "plain",
      "plain",
      "plain",
      "plain",
    ]);
    expect(plan.caffeine).toBe(80);
  });

  it("needs products with carbs", () => {
    const water = { ...gel("water", 0), carbs_g: null };
    const plan = planFueling({ products: [water], carbsPerHour: 60, firstMinute: 30, caffeineCapMg: null, minutes: 200 });
    expect(plan.stops).toEqual([]);
    expect(plan.carbsPerHour).toBeNull();
  });
});

describe("parseRaceTime", () => {
  it("reads hours and minutes, with seconds if given", () => {
    expect(parseRaceTime("4:30")).toBe(16_200);
    expect(parseRaceTime("1:52:30")).toBe(6750);
    expect(parseRaceTime("90")).toBeNull();
    expect(parseRaceTime("4:75")).toBeNull();
  });
});
