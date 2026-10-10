/** Turning a note's proposal into what's shown for confirmation, and into what's saved. */
import type { LogProposal, ProposedSet, SetInput, WorkoutInput } from "../api/client";
import { describeSet } from "./sets";
import { formatHoursMinutes } from "./units";

/** Consecutive sets that are the same, shown as one line: "Bench press: 8 × 135 lb, 3 sets". */
export type SetGroup = { first: number; count: number; set: ProposedSet };

export function groupSets(sets: ProposedSet[]): SetGroup[] {
  const groups: SetGroup[] = [];
  sets.forEach((set, index) => {
    const last = groups[groups.length - 1];
    if (last && JSON.stringify(last.set) === JSON.stringify(set)) last.count += 1;
    else groups.push({ first: index, count: 1, set });
  });
  return groups;
}

export function describeGroup(group: SetGroup): string {
  // How the set is counted and loaded comes from its values; only "per side" is a setting.
  const what = describeSet(group.set, { per_side: group.set.per_side, load: "weight", counts: "reps" });
  return group.count > 1 ? `${what}, ${group.count} sets` : what;
}

/** The workout to save: each group's exercise as picked where the note's didn't match. Null
 * while a group has no exercise. */
export function workoutToSave(
  proposal: LogProposal,
  picked: Record<number, string>,
  date: string,
  id: string,
): WorkoutInput | null {
  if (!proposal.workout) return null;
  const sets: SetInput[] = [];
  for (const group of groupSets(proposal.workout.sets)) {
    const exerciseId = group.set.exercise_id ?? picked[group.first];
    if (!exerciseId) return null;
    const { set } = group;
    const values = {
      exercise_id: exerciseId,
      reps: set.reps,
      load_kg: set.load_kg,
      load_unit: set.load_unit,
      implements: set.implements,
      level: set.level,
      duration_s: set.duration_s,
      distance_m: set.distance_m,
      per_side: set.per_side,
    };
    for (let i = 0; i < group.count; i += 1) sets.push({ ...values });
  }
  return {
    id,
    type: "strength",
    title: proposal.workout.title,
    date,
    duration_s: proposal.workout.duration_s,
    sets,
  } as WorkoutInput;
}

export function describeActivity(
  activity: LogProposal["activities"][number],
  typeName: string,
  distance: (metres: number) => string,
): string {
  return [
    activity.title ? `${typeName}: ${activity.title}` : typeName,
    activity.duration_s ? formatHoursMinutes(activity.duration_s) : null,
    activity.distance_m ? distance(activity.distance_m) : null,
    activity.rpe ? `effort ${activity.rpe}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
