import type { RaceBlock } from "../api/client";
import { addDays, formatDayLabel, todayIso } from "./dates";

function days(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

/** Where the build-up stands against the taper: "Taper starts in 9 days, on Mon, Mar 14". */
export function taperText(block: RaceBlock, today: string = todayIso()): string {
  if (block.days_until < 0) return "Race day has passed.";
  if (block.days_until === 0) return "Race day.";
  if (today < block.taper_start) {
    const until = Math.round((Date.parse(block.taper_start) - Date.parse(today)) / 86_400_000);
    return `Taper starts in ${days(until)}, on ${formatDayLabel(block.taper_start, today)}: the last ${days(block.taper_days)} ease off.`;
  }
  return `Tapering: ${days(block.days_until)} to race day. Keep it short and sharp.`;
}

/** Which week of the build-up ``today`` falls in (1 = the first), or null outside it. */
export function weekNumber(block: RaceBlock, today: string = todayIso()): number | null {
  const index = block.weeks.findIndex((w) => w.week_start <= today && today <= addDays(w.week_start, 6));
  return index >= 0 ? index + 1 : null;
}
