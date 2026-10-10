import type { Tone } from "./insights";

/** Decoupling in words: under 5% the pace held at the same effort through the run. */
export function describeDecoupling(percent: number): { text: string; tone: Tone } {
  const value = `${percent.toFixed(1)}%`;
  if (percent < 5) return { text: `${value}: pace held at the same effort`, tone: "good" };
  if (percent < 10) return { text: `${value}: some drift late in the run`, tone: "neutral" };
  return { text: `${value}: a lot of drift (heat, fatigue or too fast)`, tone: "warning" };
}

/** The share of easy, moderate and hard running over some weeks, in whole percent. */
export function zoneSplit(
  weeks: { easy_s: number; moderate_s: number; hard_s: number }[],
): { easy: number; moderate: number; hard: number } | null {
  const easy = weeks.reduce((sum, w) => sum + w.easy_s, 0);
  const moderate = weeks.reduce((sum, w) => sum + w.moderate_s, 0);
  const hard = weeks.reduce((sum, w) => sum + w.hard_s, 0);
  const total = easy + moderate + hard;
  if (total === 0) return null;
  return {
    easy: Math.round((easy / total) * 100),
    moderate: Math.round((moderate / total) * 100),
    hard: Math.round((hard / total) * 100),
  };
}
