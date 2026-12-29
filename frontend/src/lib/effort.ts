/**
 * How hard a strength set was, as reps left in the tank ("reps in reserve"): 0 is failure,
 * 4 is four or more, which is easy. Rating sets is optional; the ratings from last time turn
 * into a suggestion for this time.
 */
import type { Exercise } from "../api/client";
import type { MassUnit } from "./units";

export const EFFORTS: { rir: number; label: string }[] = [
  { rir: 4, label: "Easy" },
  { rir: 3, label: "3 left" },
  { rir: 2, label: "2 left" },
  { rir: 1, label: "1 left" },
  { rir: 0, label: "Failure" },
];

/** "Easy", "2 left", "Failure". */
export function effortLabel(rir: number): string {
  return EFFORTS.find((e) => e.rir === rir)?.label ?? `${rir} left`;
}

/** In words, for a screen reader or a list: "easy, 4 or more reps left", "1 rep left". */
export function effortWords(rir: number): string {
  if (rir >= 4) return "easy, 4 or more reps left";
  if (rir === 0) return "to failure";
  return `${rir} ${rir === 1 ? "rep" : "reps"} left`;
}

export type NextStep = {
  /** up: add weight (or reps, or a harder level); more: same load, a rep more; hold: stay. */
  kind: "up" | "more" | "hold";
  text: string;
  /** For a weighted exercise going up: the weight to try, in ``unit``. */
  weight?: number;
};

const trim = (n: number) => String(Math.round(n * 100) / 100);

/**
 * What to aim for this time, from how hard last time's sets were:
 * - every rated set with 3 or more reps left: go up a step;
 * - one with 1 or 2 left: keep the load and aim for a rep more;
 * - one to failure: stay where you are.
 * Nothing without a rating from last time.
 */
export function nextStep(
  last: { rir: number | null; weight: number | null }[],
  exercise: Pick<Exercise, "load" | "counts">,
  unit: MassUnit,
  step: number,
): NextStep | null {
  const rated = last.flatMap((s) => (s.rir === null ? [] : [s.rir]));
  if (rated.length === 0) return null;
  const hardest = Math.min(...rated);
  const weights = last.flatMap((s) => (s.weight === null ? [] : [s.weight]));
  const top = exercise.load === "weight" && weights.length ? Math.max(...weights) : null;
  const load = top !== null ? `${trim(top)} ${unit}` : exercise.load === "level" ? "this level" : null;

  if (hardest === 0) {
    return { kind: "hold", text: `Failure last time: stay at ${load ?? "this"} until it feels better` };
  }
  if (hardest >= 3) {
    if (top !== null) {
      return { kind: "up", text: `Easy last time: try ${trim(top + step)} ${unit}`, weight: top + step };
    }
    const harder =
      exercise.load === "level"
        ? "a harder level"
        : exercise.counts === "time"
          ? "holding a little longer"
          : exercise.counts === "distance"
            ? "a little farther"
            : "2 more reps";
    return { kind: "up", text: `Easy last time: try ${harder}` };
  }
  const more = exercise.counts === "reps" ? "a rep more" : "a little more";
  return {
    kind: "more",
    text: load ? `Close to your limit last time: keep ${load}, aim for ${more}` : `Close to your limit last time: aim for ${more}`,
  };
}
