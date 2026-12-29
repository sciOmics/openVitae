/** A recipe as it's put together: what's in it, and what that comes to. */
import type { Food, Ingredient, IngredientInput } from "../api/client";

export const NUTRIENTS = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g"] as const;
type Nutrient = (typeof NUTRIENTS)[number];
export type Numbers = Record<Nutrient, number | null>;

/** An ingredient being edited: servings of a food, or something with numbers of its own. */
export interface DraftIngredient {
  key: string;
  foodId: string | null;
  name: string;
  // The food's serving and what it weighs, when known.
  serving: string | null;
  servingG: number | null;
  servings: number;
  // For one serving.
  per: Numbers;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

function scaled(source: Partial<Record<Nutrient, number | null>>, factor: number): Numbers {
  const out = {} as Numbers;
  for (const name of NUTRIENTS) {
    const value = source[name];
    out[name] = value == null ? null : value * factor;
  }
  return out;
}

export function fromFood(food: Food, servings = 1): DraftIngredient {
  return {
    key: crypto.randomUUID(),
    foodId: food.id,
    name: food.brand ? `${food.name} (${food.brand})` : food.name,
    serving: food.serving,
    servingG: food.serving_g ?? null,
    servings,
    per: scaled(food, 1),
  };
}

export function fromIngredient(item: Ingredient): DraftIngredient {
  return {
    key: crypto.randomUUID(),
    foodId: item.food_id,
    name: item.name,
    serving: item.serving,
    servingG: item.serving_g,
    servings: item.servings,
    per: scaled(item, 1 / item.servings),
  };
}

/** Something without a food: a name and the numbers for the amount used. */
export function quickIngredient(name: string, numbers: Numbers): DraftIngredient {
  return { key: crypto.randomUUID(), foodId: null, name, serving: null, servingG: null, servings: 1, per: numbers };
}

/** The numbers for the amount used, rounded as they're saved. */
export function ingredientNumbers(item: DraftIngredient): Numbers {
  const out = scaled(item.per, item.servings);
  for (const name of NUTRIENTS) {
    const value = out[name];
    if (value != null) out[name] = round1(value);
  }
  return out;
}

/** The whole recipe's numbers and a serving's. Unknown amounts count as none, unless no
 * ingredient has them. */
export function addUp(items: DraftIngredient[], makes: number): { whole: Numbers; serving: Numbers } {
  const whole = {} as Numbers;
  const serving = {} as Numbers;
  const amounts = items.map(ingredientNumbers);
  for (const name of NUTRIENTS) {
    const known = amounts.map((a) => a[name]).filter((v): v is number => v != null);
    const sum = known.length ? known.reduce((a, b) => a + b, 0) : name === "calories" ? 0 : null;
    whole[name] = sum == null ? null : round1(sum);
    serving[name] = sum == null ? null : round1(sum / (makes > 0 ? makes : 1));
  }
  return { whole, serving };
}

/** What's sent: servings of a food (its numbers follow it), or the name and numbers. */
export function toInput(item: DraftIngredient): IngredientInput {
  if (item.foodId) return { food_id: item.foodId, servings: item.servings };
  return { name: item.name, servings: item.servings, ...ingredientNumbers(item) };
}

/** "2 × 1/2 cup (80 g)", "250 g" of a food that comes by the 100 g, or "1.5 servings" of
 * something without a food. */
export function amountLabel(item: DraftIngredient): string {
  const count = item.servings.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (!item.serving) return item.servings === 1 ? "" : `${count} servings`;
  const grams = item.servingG ? `${Math.round(item.servings * item.servingG).toLocaleString()} g` : null;
  if (grams && /^[\d.]+\s*g$/.test(item.serving.trim())) return grams;
  const label = item.servings === 1 ? item.serving : `${count} × ${item.serving}`;
  return grams ? `${label} (${grams})` : label;
}
