/** Wording for supplement doses and schedules. */

// Units written as symbols never take a plural "s".
const SYMBOL_UNITS = new Set(["g", "mg", "mcg", "µg", "kg", "ml", "l", "iu", "oz", "fl oz", "tsp", "tbsp"]);

/** "5 g", "1 scoop", "2 scoops", "1000 IU". */
export function formatDose(amount: number, unit: string): string {
  const number = Number.isInteger(amount) ? String(amount) : String(Number(amount.toFixed(2)));
  const plural = amount !== 1 && !SYMBOL_UNITS.has(unit.toLowerCase()) && !unit.endsWith("s");
  return `${number} ${plural ? `${unit}s` : unit}`;
}

export const SCHEDULES = [
  { value: "daily", label: "Daily" },
  { value: "training_days", label: "Training days" },
  { value: "as_needed", label: "As needed" },
];

export function scheduleLabel(schedule: string): string {
  return { daily: "daily", training_days: "on training days", as_needed: "as needed" }[schedule] ?? schedule;
}

export const COMMON_UNITS = ["g", "mg", "mcg", "IU", "scoop", "capsule", "tablet", "ml", "serving"];
