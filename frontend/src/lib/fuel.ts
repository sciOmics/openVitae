import type { FuelProduct } from "../api/client";

export const FUEL_CATEGORIES: { value: FuelProduct["category"]; label: string }[] = [
  { value: "gel", label: "Gels" },
  { value: "chew", label: "Chews" },
  { value: "bar", label: "Bars" },
  { value: "drink_mix", label: "Drink mixes" },
  { value: "real_food", label: "Real food" },
  { value: "other", label: "Other" },
];

/** "Trailfuel Energy gel · Ginger": brand, product and flavour. */
export function fuelName(product: Pick<FuelProduct, "brand" | "name" | "flavor">): string {
  const name = [product.brand, product.name].filter(Boolean).join(" ");
  return product.flavor ? `${name} · ${product.flavor}` : name;
}

/** "25 g carbs · 50 mg sodium · 75 mg caffeine · 100 kcal" per serving, as far as known. */
export function fuelFacts(
  product: Pick<FuelProduct, "carbs_g" | "sodium_mg" | "caffeine_mg" | "calories">,
): string {
  const n = (value: number) => String(Math.round(value * 10) / 10);
  return [
    product.carbs_g !== null && `${n(product.carbs_g)} g carbs`,
    product.sodium_mg !== null && `${n(product.sodium_mg)} mg sodium`,
    product.caffeine_mg !== null && product.caffeine_mg > 0 && `${n(product.caffeine_mg)} mg caffeine`,
    product.calories !== null && `${n(product.calories)} kcal`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Minutes into an activity from "45" or "1:05" (hours and minutes); null when unreadable. */
export function parseMinute(text: string): number | null {
  const value = text.trim();
  if (!value) return null;
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(value);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  return /^\d{1,4}$/.test(value) ? Number(value) : null;
}

/** "0:45", "1:05": minutes into an activity, as hours and minutes. */
export function formatMinute(minute: number): string {
  return `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`;
}
