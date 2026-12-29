import { describe, expect, it } from "vitest";
import type { FoodEntry } from "../api/client";
import { amount, mealCalories, mealNow, servingsLabel, share } from "./food";

const entry = (meal: FoodEntry["meal"], calories: number): FoodEntry => ({
  id: `${meal}-${calories}`,
  date: "2026-10-08",
  meal,
  food_id: null,
  name: "Something",
  servings: 1,
  calories,
  protein_g: null,
  carbs_g: null,
  fat_g: null,
  fiber_g: null,
  note: null,
});

describe("food", () => {
  it("writes amounts and servings", () => {
    expect(amount(1119.5, "kcal")).toMatch(/^1[,.\u202f\u00a0]?120$/);
    expect(amount(79.8, "g")).toBe("79.8");
    expect(servingsLabel(1, "1/2 cup")).toBe("1/2 cup");
    expect(servingsLabel(1.5, "1/2 cup")).toBe("1.5 × 1/2 cup");
    expect(servingsLabel(1, null)).toBeNull();
  });

  it("adds up a meal and shows progress", () => {
    const entries = [entry("lunch", 640), entry("dinner", 300), entry("lunch", 120)];
    expect(mealCalories(entries, "lunch")).toBe(760);
    expect(share(1300, 2600)).toBe(50);
    expect(share(3000, 2600)).toBe(100);
    expect(share(100, null)).toBeNull();
  });

  it("guesses the meal from the time", () => {
    expect(mealNow(new Date(2026, 9, 8, 7))).toBe("breakfast");
    expect(mealNow(new Date(2026, 9, 8, 12))).toBe("lunch");
    expect(mealNow(new Date(2026, 9, 8, 19))).toBe("dinner");
    expect(mealNow(new Date(2026, 9, 8, 22))).toBe("snack");
  });
});
