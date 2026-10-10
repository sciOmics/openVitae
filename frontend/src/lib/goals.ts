import type { Goal, Milestone } from "../api/client";
import { formatDayLabel } from "./dates";
import { formatDisplayValue, metricDisplay } from "./metrics";
import {
  formatDistance,
  formatDuration,
  kgToUnit,
  roundTo,
  type DistanceUnit,
  type MassUnit,
} from "./units";

export const MILESTONE_KINDS: { value: Milestone["kind"]; label: string }[] = [
  { value: "rank", label: "Rank or grade" },
  { value: "membership", label: "Membership" },
  { value: "achievement", label: "Achievement" },
  { value: "other", label: "Other" },
];

export type GoalUnits = { distance: DistanceUnit; mass: MassUnit; lifting: MassUnit };

export const GOAL_KINDS: { value: Goal["kind"]; label: string }[] = [
  { value: "metric", label: "Body" },
  { value: "run", label: "Run" },
  { value: "lift", label: "Lift" },
  { value: "completion", label: "Other" },
];

/** A value in the goal's measure, as shown: "21.3%", "49:12", "63.3 lb". */
export function formatGoalValue(goal: Goal, value: number, units: GoalUnits): string {
  switch (goal.kind) {
    case "metric": {
      const display = metricDisplay(goal.metric!, units.mass);
      return formatDisplayValue(display.toDisplay(value), display);
    }
    case "run":
      return formatDuration(value);
    case "lift":
      return `${roundTo(kgToUnit(value, units.lifting), 1)} ${units.lifting}`;
    default:
      return String(value);
  }
}

/** What the goal asks for: "At most 24.7%", "10.0 km in 50:00", "Estimated 1RM of 30 kg". */
export function describeTarget(goal: Goal, units: GoalUnits): string | null {
  if (goal.target_value === null) return null;
  const target = formatGoalValue(goal, goal.target_value, units);
  switch (goal.kind) {
    case "metric":
      return `${goal.direction === "at_least" ? "At least" : "At most"} ${target}`;
    case "run":
      return `${formatDistance(goal.distance_m!, units.distance, 1)} in ${target}`;
    case "lift":
      return `Estimated 1RM of ${target}`;
    default:
      return null;
  }
}

/**
 * When a measurement goal would be reached at the rate of the last four weeks, against its
 * deadline: "At this rate, around Nov 28: before your deadline".
 */
export function describeProjection(
  goal: Goal,
  today: string,
): { text: string; tone: "good" | "warning" | "neutral" } | null {
  if (!goal.projected_on || goal.achieved_on) return null;
  const when = `At this rate, around ${formatDayLabel(goal.projected_on, today)}`;
  if (!goal.target_date) return { text: when, tone: "neutral" };
  return goal.projected_on <= goal.target_date
    ? { text: `${when}: before your deadline`, tone: "good" }
    : { text: `${when}: after your deadline`, tone: "warning" };
}

/** Where it stands: "Achieved Oct 4", "Due today", "83 days left", "12 days overdue". */
export function goalStatus(goal: Goal, today: string): { label: string; color: string } | null {
  if (goal.achieved_on) {
    return { label: `Achieved ${formatDayLabel(goal.achieved_on, today)}`, color: "green" };
  }
  if (goal.days_left === null) return null;
  if (goal.days_left === 0) return { label: "Due today", color: "orange" };
  if (goal.days_left < 0) {
    const days = -goal.days_left;
    return { label: `${days} ${days === 1 ? "day" : "days"} overdue`, color: "orange" };
  }
  return { label: `${goal.days_left} ${goal.days_left === 1 ? "day" : "days"} left`, color: "gray" };
}
