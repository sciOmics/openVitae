/** The food log's words and numbers. */
import type { FoodEntry } from "../api/client";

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
