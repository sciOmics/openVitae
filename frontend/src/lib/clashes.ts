/**
 * The clash check: a heavy leg session (effort 7 or more, mostly leg exercises) within a day
 * before a key run (a long run, intervals or a race), which tired legs would spoil. Planned
 * workouts have a day and a time of day, not an hour, so "within a day" is the day before, or
 * the same day with the legs in the morning and the run in the evening.
 */
import type { Activity, PlannedWorkout, ScheduleSlot, WorkoutTemplate } from "../api/client";
import { addDays, todayIso } from "./dates";
import { RUN_TYPES, scheduledFor, suggestedTemplate } from "./planning";

/** Effort (1 to 10) from which a leg session counts as heavy. */
export const HEAVY_EFFORT = 7;
/** The share of a session's sets that are leg exercises, from which it's a leg session. */
const LEG_SHARE = 0.5;

const KEY_WORDS = new Set(["long", "interval", "intervals", "race"]);
const EASY_WORDS = new Set(["easy", "recovery", "shakeout"]);

type TimeOfDay = "morning" | "evening" | "any";

/** One session in the plan, as the clash check sees it. */
export type PlanSession = {
  /** The planned workout's id, the activity's id, or "slot:<id>:<date>" for a schedule slot. */
  key: string;
  date: string;
  timeOfDay: TimeOfDay;
  name: string;
  /** Heavy legs: the effort, and whether it's the template's last time rather than this one. */
  legs: { effort: number; lastTime: boolean } | null;
  /** A key run that's still to come. */
  keyRun: boolean;
  /** Still to do: a legs warning is only worth showing on what can still change. */
  upcoming: boolean;
};

function words(text: string | null | undefined): string[] {
  return (text ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** A run whose tags (first) or title say long run, intervals or race. */
export function isKeyRun(type: string, title: string | null, tags: string[] = []): boolean {
  if (!RUN_TYPES.has(type)) return false;
  // A tag about the week ("Recovery week") says nothing about the session.
  const tagWords = tags.filter((t) => !words(t).includes("week")).flatMap(words);
  if (tagWords.some((w) => EASY_WORDS.has(w))) return false;
  if (tagWords.some((w) => KEY_WORDS.has(w))) return true;
  const titleWords = words(title);
  return titleWords.some((w) => KEY_WORDS.has(w)) && !titleWords.some((w) => EASY_WORDS.has(w));
}

/** Whether at least half of a template's sets are leg exercises. */
export function legTemplate(template: WorkoutTemplate | undefined): boolean {
  if (!template || template.items.length === 0) return false;
  const legs = template.items.filter((item) => item.exercise.category === "legs").length;
  return legs / template.items.length >= LEG_SHARE;
}

function activityLegs(activity: Activity): PlanSession["legs"] {
  if (activity.set_count === 0 || activity.leg_sets / activity.set_count < LEG_SHARE) return null;
  return activity.rpe != null && activity.rpe >= HEAVY_EFFORT
    ? { effort: activity.rpe, lastTime: false }
    : null;
}

function templateLegs(template: WorkoutTemplate | undefined): PlanSession["legs"] {
  if (!legTemplate(template) || template?.last_effort == null) return null;
  return template.last_effort >= HEAVY_EFFORT ? { effort: template.last_effort, lastTime: true } : null;
}

function activityTime(activity: Activity): TimeOfDay {
  if (!activity.start_time) return "any";
  return Number(activity.start_time.slice(0, 2)) < 12 ? "morning" : "evening";
}

function fromActivity(activity: Activity, name: string): PlanSession {
  return {
    key: activity.id,
    date: activity.date,
    timeOfDay: activityTime(activity),
    name,
    legs: activityLegs(activity),
    keyRun: false,
    upcoming: false,
  };
}

/**
 * Every session in the plan from ``days``: planned workouts (as done, once they are), the weekly
 * schedule's on days the plan leaves open, and what was logged without a plan.
 */
export function planSessions({
  days,
  planned,
  activities,
  slots,
  templates,
  name,
  today = todayIso(),
}: {
  days: string[];
  planned: PlannedWorkout[];
  activities: Activity[];
  slots: ScheduleSlot[];
  templates: WorkoutTemplate[];
  /** How a planned workout or slot is named on the page. */
  name: (item: {
    planned?: PlannedWorkout;
    slot?: ScheduleSlot;
    template?: WorkoutTemplate;
    activity?: Activity;
  }) => string;
  today?: string;
}): PlanSession[] {
  const byId = new Map(activities.map((a) => [a.id, a]));
  const templateById = new Map(templates.map((t) => [t.id, t]));
  const linked = new Set(planned.map((p) => p.activity?.id).filter(Boolean));
  const unplanned = activities.filter((a) => !linked.has(a.id));
  const sessions: PlanSession[] = [];

  for (const p of planned) {
    const template = p.template_id ? templateById.get(p.template_id) : undefined;
    const done = p.activity ? byId.get(p.activity.id) : undefined;
    const upcoming = p.status === "planned" && p.date >= today;
    sessions.push({
      key: p.id,
      date: p.date,
      timeOfDay: p.time_of_day,
      name: name({ planned: p, template }),
      legs: done ? activityLegs(done) : upcoming ? templateLegs(template) : null,
      keyRun: upcoming && isKeyRun(p.type, p.title, p.tags),
      upcoming,
    });
  }

  for (const day of days) {
    const dayUnplanned = unplanned.filter((a) => a.date === day);
    for (const entry of scheduledFor(day, slots, planned, dayUnplanned)) {
      const { slot, activity } = entry;
      if (activity) {
        sessions.push(fromActivity(activity, name({ activity })));
        continue;
      }
      if (day < today) continue;
      // Only today's rotation suggestion is certain; a fixed template is the same any day.
      const template =
        slot.template_id || day === today
          ? suggestedTemplate(slot, templates)
          : undefined;
      sessions.push({
        key: `slot:${slot.id}:${day}`,
        date: day,
        timeOfDay: slot.time_of_day,
        name: name({ slot, template }),
        legs: templateLegs(template),
        keyRun: isKeyRun(slot.type, slot.title),
        upcoming: true,
      });
    }
  }

  const fulfilledBySlot = new Set(sessions.map((s) => s.key));
  for (const activity of unplanned) {
    if (fulfilledBySlot.has(activity.id)) continue;
    sessions.push(fromActivity(activity, name({ activity })));
  }
  return sessions;
}

/** A heavy leg session before a key run, worded for each of the two rows. */
export type Clash = { legs: PlanSession; run: PlanSession };

export function findClashes(sessions: PlanSession[]): Clash[] {
  const clashes: Clash[] = [];
  for (const run of sessions.filter((s) => s.keyRun)) {
    for (const legs of sessions) {
      if (!legs.legs || legs.key === run.key) continue;
      const dayBefore = legs.date === addDays(run.date, -1);
      const sameDay =
        legs.date === run.date && legs.timeOfDay === "morning" && run.timeOfDay === "evening";
      if (dayBefore || sameDay) clashes.push({ legs, run });
    }
  }
  return clashes;
}

/** Each row's warning, by its session's key: the run's says what comes before it, and an
 * upcoming leg session's says what it comes before. */
export function clashWarnings(clashes: Clash[]): Map<string, string> {
  const warnings = new Map<string, string>();
  for (const { legs, run } of clashes) {
    const sameDay = legs.date === run.date;
    const effort = `effort ${legs.legs!.effort}${legs.legs!.lastTime ? " last time" : ""}`;
    warnings.set(
      run.key,
      `Heavy legs ${sameDay ? "that morning" : "the day before"}: ${legs.name}, ${effort}`,
    );
    if (legs.upcoming) {
      warnings.set(legs.key, `Heavy legs ${sameDay ? "the morning of" : "the day before"} ${run.name}`);
    }
  }
  return warnings;
}
