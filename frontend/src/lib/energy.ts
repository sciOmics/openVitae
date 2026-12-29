/** Energy balance a week at a time. */
import type { EnergyDay } from "../api/client";
import { weekStartOf, type WeekStart } from "./dates";

export type EnergyWeek = {
  week: string;
  // Averages over the days that have a number, and the weight trend's change (kg) since the
  // last reading before the week, when there's a reading in it.
  intake: number | null;
  burned: number | null;
  logged: number;
  weightChange: number | null;
};

const average = (values: number[]) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

export function weeklyEnergy(days: EnergyDay[], weekStart: WeekStart): EnergyWeek[] {
  const weeks = new Map<string, EnergyDay[]>();
  for (const day of days) {
    const key = weekStartOf(day.date, weekStart);
    weeks.set(key, [...(weeks.get(key) ?? []), day]);
  }
  let before: number | null = null;
  return [...weeks.entries()].map(([week, these]) => {
    const intakes = these.map((d) => d.intake).filter((v): v is number => v != null);
    const burned = these.map((d) => d.burned).filter((v): v is number => v != null);
    const trend = these.map((d) => d.weight_trend).filter((v): v is number => v != null);
    const last = trend.length ? trend[trend.length - 1] : null;
    const start = before ?? (trend.length > 1 ? trend[0] : null);
    const weightChange = last != null && start != null ? last - start : null;
    if (last != null) before = last;
    return { week, intake: average(intakes), burned: average(burned), logged: intakes.length, weightChange };
  });
}
