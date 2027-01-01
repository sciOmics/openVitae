/**
 * How hard a strength set was, rated the way its exercise asks (or the account's usual way):
 * reps left in the tank ("reps in reserve": 0 is to failure, 4 is four or more), RPE out of 10,
 * easy/moderate/hard, or not at all. Rating is optional; last time's ratings turn into a
 * suggestion for this time.
 */
import type { Exercise, Profile } from "../api/client";
import type { MassUnit } from "./units";

export type EffortScale = Profile["effort_scale"];
export type Feel = "easy" | "moderate" | "hard";
/** A set's rating: one of the three, or none. */
export type SetEffort = { rir?: number | null; rpe?: number | null; feel?: Feel | null };

export const EFFORT_SCALES: { value: EffortScale; label: string; description: string }[] = [
  { value: "rir", label: "Reps left", description: "Easy, 3, 2 or 1 left, or to failure" },
  { value: "rpe", label: "RPE", description: "Rate of perceived exertion, 6 to 10" },
  { value: "feel", label: "Easy, moderate, hard", description: "How it felt" },
  { value: "none", label: "None", description: "Sets aren't rated" },
];

export const EFFORTS: { rir: number; label: string }[] = [
  { rir: 4, label: "Easy" },
  { rir: 3, label: "3 left" },
  { rir: 2, label: "2 left" },
  { rir: 1, label: "1 left" },
  { rir: 0, label: "To failure" },
];

const RPES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const FEELS: Feel[] = ["easy", "moderate", "hard"];

/**
 * The scale an exercise's sets are rated on: its own, else the account's. Reps left makes no
 * sense for a hold or a carry, so those follow the account's as easy/moderate/hard instead.
 */
export function effortScale(
  exercise: { effort?: EffortScale | null; counts: Exercise["counts"] },
  usual: EffortScale,
): EffortScale {
  if (exercise.effort) return exercise.effort;
  return usual === "rir" && exercise.counts !== "reps" ? "feel" : usual;
}

/** The ratings to pick from on a scale, each with its label and its words for a screen reader. */
export function effortChoices(scale: EffortScale): { effort: SetEffort; label: string; words: string }[] {
  if (scale === "rir") return EFFORTS.map((e) => ({ effort: { rir: e.rir }, label: e.label, words: effortWords(e.rir) }));
  if (scale === "rpe") return RPES.map((rpe) => ({ effort: { rpe }, label: String(rpe), words: `RPE ${rpe} out of 10` }));
  if (scale === "feel") return FEELS.map((feel) => ({ effort: { feel }, label: capitalised(feel), words: feel }));
  return [];
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Whether two ratings are the same. */
export function sameEffort(a: SetEffort, b: SetEffort): boolean {
  return (a.rir ?? null) === (b.rir ?? null) && (a.rpe ?? null) === (b.rpe ?? null) && (a.feel ?? null) === (b.feel ?? null);
}

/** Whether a set was rated at all. */
export function rated(e: SetEffort): boolean {
  return e.rir != null || e.rpe != null || e.feel != null;
}

/** "Easy", "2 left", "To failure" (reps left). */
export function effortLabel(rir: number): string {
  return EFFORTS.find((e) => e.rir === rir)?.label ?? `${rir} left`;
}

/** A rating however it was made: "2 left", "RPE 8.5", "Hard". Null when not rated. */
export function effortText(e: SetEffort): string | null {
  if (e.rir != null) return effortLabel(e.rir);
  if (e.rpe != null) return `RPE ${e.rpe}`;
  if (e.feel != null) return capitalised(e.feel);
  return null;
}

/** In words, for a screen reader or a list: "easy, 4 or more reps left", "1 rep left". */
export function effortWords(rir: number): string {
  if (rir >= 4) return "easy, 4 or more reps left";
  if (rir === 0) return "to failure";
  return `${rir} ${rir === 1 ? "rep" : "reps"} left`;
}

/** About how many reps were left, whichever way a set was rated (as the server reckons it):
 * RPE 10 is none and 6 or less four or more; easy is 4, moderate 2, hard half of one. */
export function repsLeft(e: SetEffort): number | null {
  if (e.rir != null) return e.rir;
  if (e.rpe != null) return Math.min(4, 10 - e.rpe);
  if (e.feel != null) return { easy: 4, moderate: 2, hard: 0.5 }[e.feel];
  return null;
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
 * - every rated set with 3 or more reps left (RPE 7 or less, or easy): go up a step;
 * - one with 1 or 2 left (RPE 8 to 9, or moderate): keep the load and aim for a rep more;
 * - one to failure (RPE 9.5 or 10, or hard): stay where you are.
 * Nothing without a rating from last time.
 */
export function nextStep(
  last: (SetEffort & { weight: number | null })[],
  exercise: Pick<Exercise, "load" | "counts">,
  unit: MassUnit,
  step: number,
): NextStep | null {
  const ratings = last.filter(rated);
  if (ratings.length === 0) return null;
  const hardestSet = ratings.reduce((a, b) => (repsLeft(b)! < repsLeft(a)! ? b : a));
  const hardest = repsLeft(hardestSet)!;
  const weights = last.flatMap((s) => (s.weight === null ? [] : [s.weight]));
  const top = exercise.load === "weight" && weights.length ? Math.max(...weights) : null;
  const load = top !== null ? `${trim(top)} ${unit}` : exercise.load === "level" ? "this level" : null;

  if (hardest < 1) {
    return { kind: "hold", text: `${effortText(hardestSet)} last time: stay at ${load ?? "this"} until it feels better` };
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
