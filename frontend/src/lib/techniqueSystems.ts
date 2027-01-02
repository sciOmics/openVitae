import type { ActivityInput, CoveredInput, Technique, TechniqueSystem } from "../api/client";
import { formatDayLabel } from "./dates";

/** A step's or a start's name: its technique's, or what was written in. */
export function stepName(techniqueId: string | null, title: string | null, byId: Map<string, Technique>): string {
  return (techniqueId ? byId.get(techniqueId)?.name : undefined) ?? title ?? "A deleted technique";
}

/** Where a system starts, if it says. */
export function startName(system: TechniqueSystem, byId: Map<string, Technique>): string | null {
  if (!system.start_id && !system.start_title) return null;
  return stepName(system.start_id, system.start_title, byId);
}

/** "From closed guard · 3 techniques · drilled 2×, last Dec 27". */
export function systemSummary(system: TechniqueSystem, byId: Map<string, Technique>): string {
  const start = startName(system, byId);
  const count = system.steps.length;
  return [
    start ? `From ${start.charAt(0).toLowerCase()}${start.slice(1)}` : null,
    `${count} ${count === 1 ? "technique" : "techniques"}`,
    system.last_drilled ? `drilled ${system.times_drilled}×, last ${formatDayLabel(system.last_drilled)}` : "not drilled yet",
  ]
    .filter(Boolean)
    .join(" · ");
}

export type DrillDetails = { date: string; minutes: number | null; rpe: number | null; notes: string };

/** A drilling session of the whole system, as an activity and what it covered: each step,
 * linked to the system so it counts toward it. */
export function drillPayload(
  system: TechniqueSystem,
  details: DrillDetails,
  id: string = crypto.randomUUID(),
): { activity: ActivityInput; covered: CoveredInput[] } {
  const seconds = details.minutes ? details.minutes * 60 : null;
  return {
    activity: {
      id,
      type: system.discipline,
      title: system.name,
      date: details.date,
      start_time: null,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      duration_s: seconds,
      rpe: details.rpe,
      notes: details.notes.trim() || null,
      extra: seconds ? { drilling_s: seconds } : {},
    },
    covered: system.steps.map((step) => ({
      block: "drill",
      technique_id: step.technique_id,
      system_step_id: step.id,
      title: step.technique_id ? null : step.title,
      notes: null,
    })),
  };
}
