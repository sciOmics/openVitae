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
