import type { Discipline } from "../theme";

const BY_TYPE: Record<string, Discipline> = {
  run: "run",
  trail_run: "run",
  treadmill_run: "run",
  walk: "cardio",
  hike: "cardio",
  bike: "cardio",
  swim: "cardio",
  stair_climber: "cardio",
  strength: "strength",
  bjj: "martial",
  muay_thai: "martial",
  yoga: "mobility",
  mobility: "mobility",
  rehab: "mobility",
};

/** The discipline whose colour an activity type takes; none for types of your own. */
export function disciplineOf(type: string): Discipline | undefined {
  return BY_TYPE[type];
}
