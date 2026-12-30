import type { ActivityInput, CoveredInput, SessionPlan } from "../api/client";
import { blockTimes } from "./matSession";
import { keep } from "./storage";

/** A class plan under way on this device: kept in the browser, so a reload or a locked phone
 * doesn't lose it, until it's finished or discarded. */
export type PlanSession = {
  planId: string;
  activityId: string;
  startedAt: string;
  done: Record<string, boolean>;
  notes: Record<string, string>;
};

const key = (planId: string) => `openvitae.planSession.${planId}`;

export function loadPlanSession(planId: string): PlanSession | null {
  try {
    const raw = localStorage.getItem(key(planId));
    return raw ? (JSON.parse(raw) as PlanSession) : null;
  } catch {
    return null;
  }
}

export function savePlanSession(session: PlanSession): void {
  keep(key(session.planId), JSON.stringify(session));
}

export function clearPlanSession(planId: string): void {
  try {
    localStorage.removeItem(key(planId));
  } catch {
    // nothing kept
  }
}

export function startPlanSession(plan: SessionPlan, now: Date = new Date()): PlanSession {
  return { planId: plan.id, activityId: crypto.randomUUID(), startedAt: now.toISOString(), done: {}, notes: {} };
}

/** Seconds since it started, capped at 12 hours in case it's finished the next day. */
export function elapsedSeconds(session: PlanSession, now: Date = new Date()): number {
  const seconds = Math.round((now.getTime() - new Date(session.startedAt).getTime()) / 1000);
  return Math.min(Math.max(seconds, 0), 12 * 3600);
}

/** The local date and time of an instant, as the API takes them. */
export function localDateAndTime(instant: Date): { date: string; time: string } {
  const local = new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 19) };
}

export type FinishDetails = {
  date: string;
  startTime: string | null;
  minutes: number | null;
  rpe: number | null;
  notes: string;
};

/** The session as an activity, and what it covered: the blocks ticked off, in the plan's order. */
export function planSessionPayload(
  plan: SessionPlan,
  session: PlanSession,
  details: FinishDetails,
): { activity: ActivityInput; covered: CoveredInput[] } {
  return {
    activity: {
      id: session.activityId,
      type: plan.discipline,
      title: plan.name,
      date: details.date,
      start_time: details.startTime,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      duration_s: details.minutes ? details.minutes * 60 : null,
      rpe: details.rpe,
      notes: details.notes.trim() || null,
      // Sparring and drilling time, from the blocks done.
      extra: blockTimes(plan.items.filter((item) => session.done[item.id])),
    },
    covered: plan.items
      .filter((item) => session.done[item.id])
      .map((item) => ({
        block: item.block,
        technique_id: item.technique_id,
        plan_item_id: item.id,
        title: item.technique_id ? null : item.title,
        notes: session.notes[item.id]?.trim() || null,
      })),
  };
}
