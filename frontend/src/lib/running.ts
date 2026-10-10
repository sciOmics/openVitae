import type { Tone } from "./insights";

/** Decoupling in words: under 5% the pace held at the same effort through the run. */
export function describeDecoupling(percent: number): { text: string; tone: Tone } {
  const value = `${percent.toFixed(1)}%`;
  if (percent < 5) return { text: `${value}: pace held at the same effort`, tone: "good" };
  if (percent < 10) return { text: `${value}: some drift late in the run`, tone: "neutral" };
  return { text: `${value}: a lot of drift (heat, fatigue or too fast)`, tone: "warning" };
}
