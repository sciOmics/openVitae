/** The food log's words and numbers. */
import type { Food, FoodEntry, FoodEntryInput, SavedMeal, SavedMealInput } from "../api/client";

export const MEALS = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
  { value: "snack", label: "Snacks" },
] as const;

export type Meal = (typeof MEALS)[number]["value"];

/** "1,119", "79.8": calories whole, grams to a decimal when they have one. */
export function amount(value: number, unit: "kcal" | "g"): string {
  return unit === "kcal"
    ? Math.round(value).toLocaleString()
    : value.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** "1.5 × 1/2 cup" or just "1/2 cup", for a food's servings; nothing for a quick entry. */
export function servingsLabel(servings: number, serving: string | null): string | null {
  if (!serving) return servings === 1 ? null : `${amount(servings, "g")} servings`;
  return servings === 1 ? serving : `${amount(servings, "g")} × ${serving}`;
}

/** A meal's calories. */
export function mealCalories(entries: FoodEntry[], meal: Meal): number {
  return entries.filter((e) => e.meal === meal).reduce((sum, e) => sum + e.calories, 0);
}

/** How far along a target is, 0 to 100, for a progress bar. */
export function share(value: number, target: number | null | undefined): number | null {
  if (!target) return null;
  return Math.min(100, Math.round((value / target) * 100));
}

/** The meal for now: breakfast before 10, lunch before 3, dinner before 9, else a snack. */
export function mealNow(now: Date = new Date()): Meal {
  const hour = now.getHours();
  if (hour < 10) return "breakfast";
  if (hour < 15) return "lunch";
  if (hour < 21) return "dinner";
  return "snack";
}

type Numbers = Pick<FoodEntry, "calories" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g">;
const NUTRIENTS = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g"] as const;

/** Scales numbers by a factor, leaving out the ones not known. */
function scaled(numbers: Numbers, by: number): Numbers {
  const round = (n: number) => Math.round(n * by * 10) / 10;
  return {
    calories: round(numbers.calories),
    protein_g: numbers.protein_g != null ? round(numbers.protein_g) : null,
    carbs_g: numbers.carbs_g != null ? round(numbers.carbs_g) : null,
    fat_g: numbers.fat_g != null ? round(numbers.fat_g) : null,
    fiber_g: numbers.fiber_g != null ? round(numbers.fiber_g) : null,
  };
}

/** A food picked to log, one of several added together, with how many servings. */
export type PickedFood = {
  key: string;
  /** One of your foods, whose numbers the server copies in; else the numbers below are kept. */
  foodId: string | null;
  name: string;
  /** What a serving is ("1/2 cup"), when known. */
  serving: string | null;
  servings: number | string;
  /** For one serving. */
  per: Numbers;
};

export function pickFood(food: Food, servings = 1): PickedFood {
  return {
    key: crypto.randomUUID(),
    foodId: food.id,
    name: food.brand ? `${food.name} (${food.brand})` : food.name,
    serving: food.serving,
    servings,
    per: Object.fromEntries(NUTRIENTS.map((n) => [n, food[n]])) as Numbers,
  };
}

/** A food of a saved meal: its numbers are for the amount, so a serving is a share of them. */
export function pickItem(item: SavedMeal["items"][number]): PickedFood {
  return {
    key: crypto.randomUUID(),
    foodId: item.food_id,
    name: item.name,
    serving: null,
    servings: item.servings,
    per: scaled(item, 1 / item.servings),
  };
}

/** Numbers of its own, logged once without keeping a food. */
export function pickQuick(name: string, numbers: Numbers): PickedFood {
  return { key: crypto.randomUUID(), foodId: null, name, serving: null, servings: 1, per: numbers };
}

/** What a picked food comes to. */
export function pickedNumbers(pick: PickedFood): Numbers {
  return scaled(pick.per, Number(pick.servings) || 0);
}

/** The entry to log for a picked food. */
export function entryOfPick(pick: PickedFood, date: string, meal: Meal): FoodEntryInput {
  const servings = Number(pick.servings);
  if (pick.foodId) return { date, meal, food_id: pick.foodId, servings };
  return { date, meal, name: pick.name, servings, ...pickedNumbers(pick) };
}

/** The same entry on another day: its numbers as they were logged, and its food, if still there. */
export function copyOfEntry(entry: FoodEntry, date: string, meal: Meal): FoodEntryInput {
  return {
    date,
    meal,
    food_id: entry.food_id,
    servings: entry.servings,
    name: entry.name,
    ...Object.fromEntries(NUTRIENTS.map((n) => [n, entry[n]])),
  } as FoodEntryInput;
}

/** A meal's entries as the foods of a saved meal. */
export function savedItemsOf(entries: FoodEntry[]): SavedMealInput["items"] {
  return entries.map((e) => ({
    food_id: e.food_id,
    servings: e.servings,
    name: e.name,
    ...Object.fromEntries(NUTRIENTS.map((n) => [n, e[n]])),
  }));
}
