import type { Tone } from "./insights";

/**
 * This week against the usual (the average of the four weeks before), e.g. "+25% on your
 * usual 12.0 km". ``better`` says which way is good, for the tone; "none" stays neutral.
 */
export function compareWithUsual(
  thisWeek: number | null | undefined,
  usual: number | null | undefined,
  better: "up" | "down" | "none",
  formatUsual: (value: number) => string,
): { text: string; tone: Tone } | null {
  if (thisWeek == null || usual == null) return null;
  if (usual === 0) return thisWeek === 0 ? null : { text: "nothing the weeks before", tone: "neutral" };
  const change = Math.round(((thisWeek - usual) / usual) * 100);
  if (Math.abs(change) < 5) return { text: `about your usual ${formatUsual(usual)}`, tone: "neutral" };
  const sign = change > 0 ? "+" : "−";
  const good = better === "none" ? null : (change > 0) === (better === "up");
  return {
    text: `${sign}${Math.abs(change)}% on your usual ${formatUsual(usual)}`,
    tone: good === null ? "neutral" : good ? "good" : "warning",
  };
}
