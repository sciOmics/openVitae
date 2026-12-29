import { describe, expect, it } from "vitest";
import type { Food, FoodEntry } from "../api/client";
import {
  amount,
  copyOfEntry,
  entryOfPick,
  mealCalories,
  mealNow,
  pickedNumbers,
  pickFood,
  pickItem,
  pickQuick,
  savedItemsOf,
  servingsLabel,
  share,
} from "./food";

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

describe("faster meals", () => {
  const oats = {
    id: "food-oats",
    name: "Rolled oats",
    brand: "Bob's",
    serving: "1/2 cup",
    calories: 150,
    protein_g: 5,
    carbs_g: 27,
    fat_g: 3,
    fiber_g: null,
  } as Food;

  it("logs a picked food by its servings, and numbers of its own when there's no food", () => {
    const pick = { ...pickFood(oats), servings: 1.5 };
    expect(pick.name).toBe("Rolled oats (Bob's)");
    expect(pickedNumbers(pick)).toEqual({ calories: 225, protein_g: 7.5, carbs_g: 40.5, fat_g: 4.5, fiber_g: null });
    expect(entryOfPick(pick, "2026-12-29", "breakfast")).toEqual({
      date: "2026-12-29",
      meal: "breakfast",
      food_id: "food-oats",
      servings: 1.5,
    });
    const coffee = pickQuick("Coffee", { calories: 5, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null });
    expect(entryOfPick({ ...coffee, servings: 2 }, "2026-12-29", "breakfast")).toMatchObject({
      name: "Coffee",
      servings: 2,
      calories: 10,
    });
  });

  it("takes a saved meal's foods by the serving, and copies an entry as it was logged", () => {
    const item = { food_id: null, name: "Toast", servings: 2, calories: 300, protein_g: 11, carbs_g: null, fat_g: null, fiber_g: null };
    const pick = pickItem(item);
    expect(pick.per.calories).toBe(150);
    expect(pickedNumbers(pick).calories).toBe(300);

    const entry = { id: "e1", date: "2026-12-28", meal: "lunch", food_id: "food-oats", name: "Rolled oats", servings: 2, calories: 300, protein_g: 10, carbs_g: 54, fat_g: 6, fiber_g: null, note: "with honey" } as FoodEntry;
    expect(copyOfEntry(entry, "2026-12-29", "lunch")).toEqual({
      date: "2026-12-29",
      meal: "lunch",
      food_id: "food-oats",
      servings: 2,
      name: "Rolled oats",
      calories: 300,
      protein_g: 10,
      carbs_g: 54,
      fat_g: 6,
      fiber_g: null,
    });
    expect(savedItemsOf([entry])[0]).toMatchObject({ food_id: "food-oats", servings: 2, calories: 300 });
  });
});
