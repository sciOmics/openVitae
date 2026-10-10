import type { Exercise, ExerciseProgress } from "../api/client";
import type { MassUnit } from "./units";

/** What an exercise's progress is measured in: weight for loaded lifts, else what a set counts. */
export type ProgressMetric = "weight" | "reps" | "time" | "distance";

export function progressMetric(exercise: Pick<Exercise, "load" | "counts">): ProgressMetric {
  if (exercise.load === "weight") return "weight";
  return exercise.counts;
}

/**
 * One unit for a whole chart: the one the latest heavy set was entered in, else the
 * exercise's own, else the profile's lifting unit.
 */
export function progressUnit(progress: ExerciseProgress, profileUnit: MassUnit): MassUnit {
  const entered = [...progress.sessions].reverse().find((s) => s.top_unit)?.top_unit;
  return entered ?? progress.exercise.default_unit ?? profileUnit;
}
