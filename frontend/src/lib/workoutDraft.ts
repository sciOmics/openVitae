/**
 * A workout in progress. It lives on the device (localStorage) until it is finished, so a closed
 * app or a dead zone at the gym can't lose it, and it is saved to the server in one request
 * with an id generated here, so retrying that request can't create a duplicate.
 */
import type { CoachWorkout, Exercise, LoggedSet, PrefillSet, SetInput, Workout, WorkoutTemplate } from "../api/client";
import { formatDayLabel } from "./dates";
import { compactSet, describeSet, setUnit, valuesFromApi, valuesToApi, type SetValues } from "./sets";
import type { Feel } from "./effort";
import { keep } from "./storage";
import { kgToUnit, roundTo, type MassUnit } from "./units";

export type DraftExercise = Pick<
  Exercise,
  "id" | "name" | "load" | "counts" | "per_side" | "implements" | "default_unit"
> &
  // How its sets are rated and its rest after a set, when it has its own; missing from drafts
  // kept before there were any.
  Partial<Pick<Exercise, "effort" | "rest_s">>;

export type DraftSet = {
  key: string;
  exercise: DraftExercise;
  templateItemId: string | null;
  implements: number;
  values: SetValues;
  done: boolean;
  // What was done last time, shown as a reminder.
  hint: string | null;
  /** The same, short enough for a column; missing from drafts kept before there was one. */
  previous?: Previous | null;
  /** How hard it was, if rated, one way: reps left in the tank (0 is to failure, 4 is four or
   * more), RPE out of 10, or how it felt. */
  rir?: number | null;
  rpe?: number | null;
  feel?: Feel | null;
  /** The template line's note, shown while doing it: a cue, how to set up, a video. */
  note?: string | null;
};

/** What a set was last time, or what the template asks for. */
export type Previous = {
  kind: "last" | "target";
  /** As compactSet gives it: "30 × 10". */
  text: string;
  /** When it was done, if last time. */
  on: string | null;
  /** How hard it was last time, if rated. */
  rir?: number | null;
  rpe?: number | null;
  feel?: Feel | null;
  /** Its weight last time, in the set's unit, for weighing up the next step. */
  weight?: number | null;
};

export type WorkoutDraft = {
  version: 1;
  // "new": a workout being done now. "edit": correcting the sets of a saved one.
  mode: "new" | "edit";
  id: string;
  templateId: string | null;
  title: string;
  type: string;
  startedAt: string;
  /** When Finish was first tapped, so a save that has to wait for a connection keeps the
   * workout's real end. Cleared when the sets change: the workout went on. */
  finishedAt?: string;
  rpe: number | null;
  notes: string;
  sets: DraftSet[];
  /** How the sets are shown: all at once, or one at a time with a timer. */
  view?: "list" | "follow";
  /** When it was paused, while it is, and the seconds spent paused before; paused time isn't
   * part of its length. */
  pausedAt?: string | null;
  pausedS?: number;
};

// Routines (stretching, yoga, rehab) are followed one step at a time by default.
const FOLLOW_ALONG_TYPES = new Set(["mobility", "yoga", "rehab"]);

export function draftView(draft: WorkoutDraft): "list" | "follow" {
  return draft.view ?? (FOLLOW_ALONG_TYPES.has(draft.type) ? "follow" : "list");
}

const STORAGE_KEYS = { new: "openvitae.workout", edit: "openvitae.workout-edit" } as const;

export function loadDraft(mode: WorkoutDraft["mode"]): WorkoutDraft | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS[mode]);
    const draft = raw ? (JSON.parse(raw) as WorkoutDraft) : null;
    return draft?.version === 1 ? draft : null;
  } catch {
    return null; // storage unavailable or corrupt: start fresh
  }
}

/** Keep the draft on the device. If there's no room, it still works for as long as the app is open. */
export function saveDraft(draft: WorkoutDraft): void {
  keep(STORAGE_KEYS[draft.mode], JSON.stringify(draft));
}

export function clearDraft(mode: WorkoutDraft["mode"]): void {
  try {
    localStorage.removeItem(STORAGE_KEYS[mode]);
  } catch {
    // nothing to clear
  }
}

/** Clear the draft once it's saved, unless another workout has been started since. */
export function clearSavedDraft(mode: WorkoutDraft["mode"], id: string): void {
  if (loadDraft(mode)?.id === id) clearDraft(mode);
}

const exerciseOf = (e: Exercise): DraftExercise => ({
  id: e.id,
  name: e.name,
  load: e.load,
  counts: e.counts,
  per_side: e.per_side,
  implements: e.implements,
  default_unit: e.default_unit,
  effort: e.effort,
  rest_s: e.rest_s,
});

/** A new set row for an exercise, empty apart from its unit. */
export function blankSet(exercise: Exercise, profileUnit: MassUnit): DraftSet {
  return {
    key: crypto.randomUUID(),
    exercise: exerciseOf(exercise),
    templateItemId: null,
    implements: exercise.implements,
    values: valuesFromApi({}, setUnit(null, exercise, profileUnit)),
    done: false,
    hint: null,
  };
}

function previousOf(prefill: PrefillSet, unit: MassUnit): Previous | null {
  if (prefill.source === "empty") return null;
  return {
    kind: prefill.source === "template" ? "target" : "last",
    text: compactSet(prefill, prefill.exercise, unit),
    on: prefill.last_done_on,
    rir: prefill.source === "template" ? null : prefill.rir,
    rpe: prefill.source === "template" ? null : prefill.rpe,
    feel: prefill.source === "template" ? null : (prefill.feel as Feel | null | undefined),
    weight: prefill.load_kg !== null ? roundTo(kgToUnit(prefill.load_kg, unit), 2) : null,
  };
}

function hintFor(prefill: PrefillSet): string | null {
  if (prefill.source === "empty") return null;
  const what = describeSet(prefill, prefill.exercise);
  if (prefill.source === "template") return `Target: ${what}`;
  const when = prefill.last_done_on ? ` (${formatDayLabel(prefill.last_done_on)})` : "";
  return `Last time${when}: ${what}`;
}

/** Start a workout from a template, pre-filled with what was done last time. */
export function draftFromPrefill(
  template: Pick<WorkoutTemplate, "id" | "name" | "activity_type">,
  prefill: PrefillSet[],
  profileUnit: MassUnit,
  now: Date = new Date(),
): WorkoutDraft {
  return {
    version: 1,
    mode: "new",
    id: crypto.randomUUID(),
    templateId: template.id,
    title: template.name,
    type: template.activity_type,
    startedAt: now.toISOString(),
    rpe: null,
    notes: "",
    sets: prefill.map((p) => {
      const unit = setUnit(p.load_unit, p.exercise, profileUnit);
      return {
        key: crypto.randomUUID(),
        exercise: exerciseOf(p.exercise),
        templateItemId: p.template_item_id,
        implements: p.implements ?? p.exercise.implements,
        values: valuesFromApi(p, unit),
        done: false,
        hint: hintFor(p),
        previous: previousOf(p, unit),
        note: p.notes,
      };
    }),
  };
}

/** Start a workout the coach drafted, without saving it as a template first. */
export function draftFromCoach(workout: CoachWorkout, profileUnit: MassUnit, now: Date = new Date()): WorkoutDraft {
  const prefill: PrefillSet[] = workout.items.map((item) => ({
    ...item,
    template_item_id: "",
    implements: item.implements ?? item.exercise.implements,
    per_side: item.exercise.per_side,
    source: "template",
    last_done_on: null,
    rir: null,
    rpe: null,
    feel: null,
  }));
  const started = draftFromPrefill({ id: "", name: workout.name, activity_type: workout.activity_type }, prefill, profileUnit, now);
  return { ...started, templateId: null, sets: started.sets.map((s) => ({ ...s, templateItemId: null })) };
}

/**
 * Pre-fill values from the template alone (its targets), for starting a workout when the server
 * can't be reached. The template list is kept on the device, so this works offline.
 */
export function prefillFromTemplate(template: WorkoutTemplate): PrefillSet[] {
  return template.items.map((item) => {
    const hasTargets = [item.reps, item.duration_s, item.distance_m, item.load_kg, item.level].some(
      (value) => value !== null,
    );
    return {
      template_item_id: item.id,
      exercise: item.exercise,
      reps: item.reps,
      duration_s: item.duration_s,
      distance_m: item.distance_m,
      load_kg: item.load_kg,
      load_unit: item.load_unit,
      implements: item.implements ?? item.exercise.implements,
      level: item.level,
      per_side: item.exercise.per_side,
      notes: item.notes,
      source: hasTargets ? "template" : "empty",
      last_done_on: null,
      rir: null,
      rpe: null,
      feel: null,
    };
  });
}

/** A workout without a template; sets are added as you go. */
export function emptyDraft(now: Date = new Date()): WorkoutDraft {
  return {
    version: 1,
    mode: "new",
    id: crypto.randomUUID(),
    templateId: null,
    title: "Strength training",
    type: "strength",
    startedAt: now.toISOString(),
    rpe: null,
    notes: "",
    sets: [],
  };
}

/** Correct the sets of a saved workout. */
export function draftFromWorkout(
  workout: Workout,
  exercises: Exercise[],
  profileUnit: MassUnit,
): WorkoutDraft {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  return {
    version: 1,
    mode: "edit",
    id: workout.activity.id,
    templateId: workout.activity.template_id,
    title: workout.activity.title ?? "Workout",
    type: workout.activity.type,
    startedAt: workout.activity.start_at ?? new Date().toISOString(),
    rpe: workout.activity.rpe,
    notes: workout.activity.notes ?? "",
    sets: workout.sets.flatMap((s: LoggedSet) => {
      const exercise = byId.get(s.exercise_id);
      if (!exercise) return [];
      return [
        {
          key: s.id,
          exercise: exerciseOf(exercise),
          templateItemId: s.template_item_id ?? null,
          implements: s.implements ?? exercise.implements,
          values: valuesFromApi(s, setUnit(s.load_unit, exercise, profileUnit)),
          done: true,
          hint: null,
          rir: s.rir,
          rpe: s.rpe,
          feel: s.feel,
        },
      ];
    }),
  };
}

/** A run of sets in a row of the same exercise, shown together; ``start`` is the first's index. */
export type SetRun = { exercise: DraftExercise; start: number; sets: DraftSet[] };

/** The notes of a run's sets, each once (a template's sets of one exercise often share one). */
export function runNote(sets: DraftSet[]): string | null {
  const notes = [...new Set(sets.map((set) => set.note?.trim()).filter(Boolean))];
  return notes.length > 0 ? notes.join("\n") : null;
}

/** The sets as runs of one exercise each. A superset (A, B, A, B) stays in its order. */
export function setRuns(sets: DraftSet[]): SetRun[] {
  const runs: SetRun[] = [];
  sets.forEach((set, index) => {
    const last = runs.at(-1);
    if (last && last.exercise.id === set.exercise.id) last.sets.push(set);
    else runs.push({ exercise: set.exercise, start: index, sets: [set] });
  });
  return runs;
}

/** The usual step up in weight: 2.5 kg, or 5 lb. */
export function weightStep(unit: MassUnit): number {
  return unit === "kg" ? 2.5 : 5;
}

/** The sets marked done, as the API expects them. */
export function setsPayload(draft: WorkoutDraft): SetInput[] {
  return draft.sets
    .filter((s) => s.done)
    .map((s) => ({
      exercise_id: s.exercise.id,
      template_item_id: s.templateItemId,
      implements: s.exercise.load === "weight" ? s.implements : null,
      per_side: s.exercise.per_side,
      rir: s.rir ?? null,
      rpe: s.rpe ?? null,
      feel: s.feel ?? null,
      ...valuesToApi(s.values, s.exercise),
    }));
}

/** How long a workout has gone on at ``end``, less the time it was paused. */
export function activeSeconds(draft: WorkoutDraft, end: Date = new Date()): number {
  const paused = (draft.pausedS ?? 0) + (draft.pausedAt ? Math.max(0, end.getTime() - Date.parse(draft.pausedAt)) / 1000 : 0);
  return Math.max(0, (end.getTime() - Date.parse(draft.startedAt)) / 1000 - paused);
}

/** The workout paused now, or carried on: the pause is added to the time spent paused. */
export function togglePause(draft: WorkoutDraft, now: Date = new Date()): WorkoutDraft {
  if (!draft.pausedAt) return { ...draft, pausedAt: now.toISOString() };
  const paused = Math.max(0, (now.getTime() - Date.parse(draft.pausedAt)) / 1000);
  return { ...draft, pausedAt: null, pausedS: (draft.pausedS ?? 0) + paused };
}

function localDateAndTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 19) };
}

/** The finished workout as one request: the activity and its done sets. It ends when Finish
 * was first tapped, or ``now``. */
export function workoutPayload(draft: WorkoutDraft, now: Date = new Date()) {
  const { date, time } = localDateAndTime(draft.startedAt);
  const end = draft.finishedAt ? new Date(draft.finishedAt) : now;
  const elapsed = Math.round(activeSeconds(draft, end));
  return {
    id: draft.id,
    type: draft.type,
    title: draft.title,
    template_id: draft.templateId,
    date,
    start_time: time,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    // Cap at 12 hours, in case a forgotten workout is finished the next day.
    duration_s: Math.min(Math.max(elapsed, 0), 12 * 3600),
    rpe: draft.rpe,
    notes: draft.notes.trim() || null,
    sets: setsPayload(draft),
  };
}

const DRAFTS_OWNER = "openvitae.workout-owner";

/** On signing in: a workout in progress belongs to whoever started it, so someone else signing
 * in on this browser starts without it. */
export function claimDrafts(userId: string): void {
  try {
    // Drafts kept before this was noted are taken to be this person's.
    const owner = localStorage.getItem(DRAFTS_OWNER);
    if (owner !== null && owner !== userId) {
      clearDraft("new");
      clearDraft("edit");
    }
    localStorage.setItem(DRAFTS_OWNER, userId);
  } catch {
    // storage unavailable: there are no drafts kept either
  }
}
