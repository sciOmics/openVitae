/** Race-day fueling: when to take what, at a rate of carbs an hour. */

export type PlanProduct = {
  id: string;
  name: string;
  carbs_g: number | null;
  sodium_mg: number | null;
  caffeine_mg: number | null;
};

export type Stop = { minute: number; product: PlanProduct };

export type FuelSchedule = {
  stops: Stop[];
  carbs: number;
  sodium: number;
  caffeine: number;
  carbsPerHour: number | null;
  sodiumPerHour: number | null;
};

// Nothing in the last minutes: it wouldn't be used before the finish.
const LAST_MINUTES = 10;

/**
 * Products are taken in turn from ``firstMinute``; after each, the next comes once its carbs
 * have been "used" at ``carbsPerHour`` (so a bigger serving waits longer). Products that would
 * take caffeine past the cap are passed over. Minutes are rounded to five.
 */
export function planFueling({
  products,
  carbsPerHour,
  firstMinute,
  caffeineCapMg,
  minutes,
}: {
  products: PlanProduct[];
  carbsPerHour: number;
  firstMinute: number;
  caffeineCapMg: number | null;
  minutes: number;
}): FuelSchedule {
  const usable = products.filter((p) => (p.carbs_g ?? 0) > 0);
  const stops: Stop[] = [];
  let at = firstMinute;
  let next = 0;
  let caffeine = 0;
  while (usable.length && carbsPerHour > 0 && at <= minutes - LAST_MINUTES && stops.length < 100) {
    let pick: PlanProduct | null = null;
    for (let k = 0; k < usable.length; k += 1) {
      const candidate = usable[(next + k) % usable.length];
      if (caffeineCapMg != null && caffeine + (candidate.caffeine_mg ?? 0) > caffeineCapMg) continue;
      pick = candidate;
      next = (next + k + 1) % usable.length;
      break;
    }
    if (!pick) break;
    stops.push({ minute: Math.round(at / 5) * 5, product: pick });
    caffeine += pick.caffeine_mg ?? 0;
    at += (60 * pick.carbs_g!) / carbsPerHour;
  }
  const sum = (key: "carbs_g" | "sodium_mg" | "caffeine_mg") =>
    stops.reduce((total, s) => total + (s.product[key] ?? 0), 0);
  const hours = minutes / 60;
  const carbs = sum("carbs_g");
  const sodium = sum("sodium_mg");
  return {
    stops,
    carbs,
    sodium,
    caffeine: sum("caffeine_mg"),
    carbsPerHour: hours > 0 && stops.length ? Math.round(carbs / hours) : null,
    sodiumPerHour: hours > 0 && stops.length ? Math.round(sodium / hours) : null,
  };
}

/** A race's time from "4:30" (hours and minutes) or "4:30:15"; seconds, or null. */
export function parseRaceTime(text: string): number | null {
  const match = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0);
}
