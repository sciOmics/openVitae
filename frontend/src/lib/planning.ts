import type {
  Activity,
  ActivityType,
  PlannedInput,
  PlannedStatus,
  PlannedWorkout,
  Race,
  ScheduleSlot,
  WorkoutTemplate,
} from "../api/client";
import { addDays, weekdayIndex, weekStartOf, type WeekStart } from "./dates";
import { formatDistance, formatDuration, type DistanceUnit } from "./units";

/** Any kind of run counts toward running volume, and fulfils a planned run (as on the server). */
export const RUN_TYPES = new Set(["run", "trail_run", "treadmill_run"]);

/** Whether an activity of ``done`` type fulfils a workout planned as ``planned``. */
export function fulfils(planned: string, done: string): boolean {
  return planned === done || (RUN_TYPES.has(planned) && RUN_TYPES.has(done));
}

export const TIME_OF_DAY = [
  { value: "any", label: "Any time" },
  { value: "morning", label: "Morning" },
  { value: "evening", label: "Evening" },
];

/** How each status is shown: always a label next to the colour, never colour alone. */
export const STATUS_META: Record<PlannedStatus, { label: string; color: string }> = {
  planned: { label: "Planned", color: "gray" },
  completed: { label: "Done", color: "green" },
  missed: { label: "Missed", color: "orange" },
  skipped: { label: "Skipped", color: "gray" },
};

/** "16 km · 1:30:00": a planned workout's targets, or null when it has none. */
export function describeTarget(
  planned: Pick<PlannedWorkout, "target_distance_m" | "target_duration_s">,
  unit: DistanceUnit,
): string | null {
  const parts = [
    planned.target_distance_m != null && formatDistance(planned.target_distance_m, unit, 1),
    planned.target_duration_s != null && formatDuration(planned.target_duration_s),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export type WeekTotals = {
  start: string;
  /** Running distance planned for the week, whatever happened to each workout. */
  plannedM: number;
  /** Running distance actually logged that week, planned or not. */
  actualM: number;
  done: number;
  total: number;
};

/** Planned against actual running distance per week, for every week from ``first`` to ``last``. */
export function weeklyTotals(
  planned: PlannedWorkout[],
  activities: Activity[],
  first: string,
  last: string,
  weekStart: WeekStart,
): WeekTotals[] {
  const weeks = new Map<string, WeekTotals>();
  for (let start = weekStartOf(first, weekStart); start <= last; start = addDays(start, 7)) {
    weeks.set(start, { start, plannedM: 0, actualM: 0, done: 0, total: 0 });
  }
  for (const item of planned) {
    const week = weeks.get(weekStartOf(item.date, weekStart));
    if (!week) continue;
    week.total += 1;
    if (item.status === "completed") week.done += 1;
    if (RUN_TYPES.has(item.type)) week.plannedM += item.target_distance_m ?? 0;
  }
  for (const activity of activities) {
    const week = weeks.get(weekStartOf(activity.date, weekStart));
    if (week && RUN_TYPES.has(activity.type)) week.actualM += activity.distance_m ?? 0;
  }
  return [...weeks.values()];
}

/** The same workout on the same weekday for ``weeks`` weeks (1 = just the one). */
export function repeatWeekly(item: PlannedInput, weeks: number): PlannedInput[] {
  return Array.from({ length: Math.max(1, weeks) }, (_, i) => ({
    ...item,
    date: addDays(item.date, 7 * i),
  }));
}

export const RACE_DISTANCES = [
  { label: "5K", metres: 5_000 },
  { label: "10K", metres: 10_000 },
  { label: "Half", metres: 21_097.5 },
  { label: "Marathon", metres: 42_195 },
  { label: "50K", metres: 50_000 },
  { label: "50 mi", metres: 80_467.2 },
  { label: "100K", metres: 100_000 },
  { label: "100 mi", metres: 160_934.4 },
];

export const RACE_KINDS = [
  { value: "road", label: "Road" },
  { value: "trail", label: "Trail" },
  { value: "ultra", label: "Ultra" },
  { value: "track", label: "Track" },
  { value: "other", label: "Other" },
];

export const RACE_STATUSES: { value: Race["status"]; label: string; color: string }[] = [
  { value: "interested", label: "Interested", color: "gray" },
  { value: "registered", label: "Registered", color: "blue" },
  { value: "completed", label: "Finished", color: "green" },
  { value: "did_not_start", label: "Did not start", color: "gray" },
  { value: "did_not_finish", label: "Did not finish", color: "orange" },
];

/** "Today", "Tomorrow", "In 23 days", "Yesterday", "12 days ago". */
export function formatCountdown(days: number): string {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}

/** The next race still to run: the soonest upcoming one you're registered for, else interested in. */
export function nextRace(races: Race[]): Race | undefined {
  const upcoming = races.filter((r) => r.days_until >= 0);
  return (
    upcoming.find((r) => r.status === "registered") ??
    upcoming.find((r) => r.status === "interested")
  );
}

/** Activity types by key and templates by id, for naming planned workouts. */
export type Lookup = {
  types: Map<string, ActivityType>;
  templates: Map<string, WorkoutTemplate>;
};

/** Its title, else its template's name, else its activity type's name. */
export function plannedName(planned: PlannedWorkout, lookup: Lookup): string {
  return (
    planned.title ||
    (planned.template_id && lookup.templates.get(planned.template_id)?.name) ||
    lookup.types.get(planned.type)?.name ||
    planned.type
  );
}

// --- Weekly schedule ---------------------------------------------------------------------------

export type ScheduledEntry = {
  slot: ScheduleSlot;
  /** An activity logged that day, outside the plan, that fulfilled this slot. */
  activity: Activity | null;
};

/**
 * The weekly schedule's suggestions for ``day``: its weekday's slots, except those a planned
 * workout of the same kind already covers (the plan wins). Each comes with the unplanned
 * activity that fulfilled it, if one was logged.
 */
export function scheduledFor(
  day: string,
  slots: ScheduleSlot[],
  planned: PlannedWorkout[],
  unplanned: Activity[],
): ScheduledEntry[] {
  const plannedTypes = planned.filter((p) => p.date === day).map((p) => p.type);
  const available = unplanned.filter((a) => a.date === day);
  const entries: ScheduledEntry[] = [];
  for (const slot of slots.filter((s) => s.weekday === weekdayIndex(day))) {
    const covered = plannedTypes.findIndex((type) => fulfils(type, slot.type));
    if (covered >= 0) {
      plannedTypes.splice(covered, 1);
      continue;
    }
    const index = available.findIndex((a) => fulfils(slot.type, a.type));
    entries.push({ slot, activity: index >= 0 ? available.splice(index, 1)[0] : null });
  }
  return entries;
}

/** The template a slot suggests: its own, or the next one in its rotation group. */
export function suggestedTemplate(
  slot: Pick<ScheduleSlot, "template_id" | "rotation_group">,
  templates: WorkoutTemplate[],
): WorkoutTemplate | undefined {
  if (slot.template_id) return templates.find((t) => t.id === slot.template_id);
  const group = slot.rotation_group?.toLocaleLowerCase();
  if (!group) return undefined;
  return templates.find(
    (t) => t.up_next && !t.archived && t.rotation_group?.toLocaleLowerCase() === group,
  );
}

/** Its title, else its template's name, else "<group> rotation", else its activity type. */
export function slotName(slot: ScheduleSlot, lookup: Lookup): string {
  return (
    slot.title ||
    (slot.template_id && lookup.templates.get(slot.template_id)?.name) ||
    (slot.rotation_group && `${slot.rotation_group} rotation`) ||
    lookup.types.get(slot.type)?.name ||
    slot.type
  );
}

/** Starting values for a new planned workout, e.g. a day's slot from the weekly schedule. */
export type PlannedDefaults = {
  date: string;
  plan_id: string | null;
  type?: string;
  time_of_day?: PlannedInput["time_of_day"];
  template_id?: string | null;
  title?: string | null;
  target_distance_m?: number | null;
  target_duration_s?: number | null;
  notes?: string | null;
  /** It comes from the weekly schedule, so it can also be skipped just this once. */
  fromSchedule?: boolean;
};

/** A new planned workout pre-filled from a schedule slot, for ``date``. */
export function slotDefaults(
  slot: ScheduleSlot,
  date: string,
  templates: WorkoutTemplate[],
  today: string,
): PlannedDefaults {
  // Only today's rotation suggestion is certain; later days keep the slot's own template.
  const template = date === today ? suggestedTemplate(slot, templates) : undefined;
  return {
    date,
    plan_id: null,
    type: slot.type,
    time_of_day: slot.time_of_day,
    template_id: template?.id ?? slot.template_id,
    title: slot.title,
    target_distance_m: slot.target_distance_m,
    target_duration_s: slot.target_duration_s,
    notes: slot.notes,
    fromSchedule: true,
  };
}
