/** Wording for supplement doses and schedules, and the daily checklist. */
import type { SupplementDay } from "../api/client";
import type { OutboxEntry } from "./outbox";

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

export type ChecklistRow = {
  supplement: SupplementDay["items"][number]["supplement"];
  /** That day's intakes, oldest first: saved ones, then ones waiting to be sent. */
  intakeIds: string[];
};

/**
 * The day's checklist with the changes still waiting to be sent: an intake logged without a
 * connection counts as taken, and one undone that way doesn't.
 */
export function checklist(day: SupplementDay, outbox: OutboxEntry[]): ChecklistRow[] {
  const waiting = outbox.filter((entry) => entry.date === day.date && !entry.refused);
  const undone = new Set(waiting.filter((e) => e.kind === "intake-undo").map((e) => e.ref));
  return day.items.map(({ supplement, intakes }) => ({
    supplement,
    // An intake just sent is both on the server and still in the outbox: counted once.
    intakeIds: [
      ...new Set([
        ...intakes.map((intake) => intake.id).filter((id) => !undone.has(id)),
        ...waiting.filter((e) => e.kind === "intake" && e.ref === supplement.id).map((e) => e.id),
      ]),
    ],
  }));
}
