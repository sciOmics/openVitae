import { useState } from "react";
import { useNavigate } from "react-router";
import type { WorkoutTemplate } from "../api/client";
import { fetchPrefill } from "../api/strength";
import { draftFromPrefill, prefillFromTemplate, saveDraft } from "../lib/workoutDraft";
import { useUnits } from "./useUnits";

/** Start a workout from a template: pre-fill it, keep it on this device, open the session. */
export function useStartWorkout() {
  const units = useUnits();
  const navigate = useNavigate();
  const [starting, setStarting] = useState<string | null>(null);

  async function start(template: WorkoutTemplate) {
    setStarting(template.id);
    try {
      const prefill = await fetchPrefill(template.id);
      saveDraft(draftFromPrefill(template, prefill.sets, units.lifting));
    } catch {
      // No connection: start from the template's targets, kept on this device.
      saveDraft(draftFromPrefill(template, prefillFromTemplate(template), units.lifting));
    }
    navigate("/workouts/session");
  }

  return { start, starting };
}
