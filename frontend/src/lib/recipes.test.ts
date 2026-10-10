import { describe, expect, it } from "vitest";
import type { Food } from "../api/client";
import { addUp, amountLabel, fromFood, fromIngredient, ingredientNumbers, quickIngredient, toInput } from "./recipes";

const rice: Food = {
  id: "rice",
  name: "Cooked rice",
  brand: null,
  serving: "1 cup",
  serving_g: 158,
  calories: 205,
  protein_g: 4.3,
  carbs_g: 44.5,
  fat_g: 0.4,
  fiber_g: 0.6,
  barcode: null,
  notes: null,
  archived: false,
  source: "manual",
  makes: null,
};
const butter = quickIngredient("Butter", { calories: 102, protein_g: null, carbs_g: null, fat_g: 11.7, fiber_g: null });

describe("recipes", () => {
  it("adds up the ingredients and divides by the servings made", () => {
    const { whole, serving } = addUp([fromFood(rice, 3), butter], 3);
    expect(whole).toEqual({ calories: 717, protein_g: 12.9, carbs_g: 133.5, fat_g: 12.9, fiber_g: 1.8 });
    expect(serving).toEqual({ calories: 239, protein_g: 4.3, carbs_g: 44.5, fat_g: 4.3, fiber_g: 0.6 });
    // Nothing known stays unknown; no ingredients at all is nothing.
    expect(addUp([butter], 1).serving.protein_g).toBeNull();
    expect(addUp([], 4).whole.calories).toBe(0);
  });

  it("scales a saved ingredient by its servings", () => {
    const saved = fromIngredient({
      food_id: "rice",
      name: "Cooked rice",
      servings: 2,
      serving: "1 cup",
      serving_g: 158,
      calories: 410,
      protein_g: 8.6,
      carbs_g: 89,
      fat_g: 0.8,
      fiber_g: 1.2,
    });
    expect(ingredientNumbers({ ...saved, servings: 3 })).toEqual(ingredientNumbers(fromFood(rice, 3)));
    expect(amountLabel(saved)).toBe("2 × 1 cup (316 g)");
    expect(amountLabel({ ...saved, serving: "100 g", servingG: 100, servings: 2.5 })).toBe("250 g");
    expect(amountLabel({ ...saved, servingG: null, servings: 1 })).toBe("1 cup");
    expect(amountLabel(butter)).toBe("");
  });

  it("sends foods by servings and anything else by its numbers", () => {
    expect(toInput(fromFood(rice, 1.5))).toEqual({ food_id: "rice", servings: 1.5 });
    expect(toInput(butter)).toEqual({
      name: "Butter",
      servings: 1,
      calories: 102,
      protein_g: null,
      carbs_g: null,
      fat_g: 11.7,
      fiber_g: null,
    });
  });
});
