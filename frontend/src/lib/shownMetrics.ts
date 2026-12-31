import { useQueryClient } from "@tanstack/react-query";
import type { Metric, Profile } from "../api/client";
import { useProfile, useUpdateProfile } from "../api/profile";

/** Which measurements are offered. One turned off in Settings → Screens leaves Body, Home,
 * Charts and Goals, and isn't offered for logging; its readings are kept. All are shown until
 * the profile has loaded. */
export function useShownMetrics() {
  const hidden = useProfile().data?.hidden_metrics ?? [];
  return {
    hidden,
    shown: (key: string) => !hidden.includes(key),
  };
}

/** The measurements to offer on Body: the ones shown, and of the ones a watch usually records
 * (sleep, steps…), only those with readings. ``keep`` stays offered whatever it is. */
export function offeredMetrics(
  metrics: Metric[],
  shown: (key: string) => boolean,
  withReadings: Set<string>,
  keep?: string | null,
): Metric[] {
  return metrics.filter(
    (m) => m.key === keep || (!m.archived && shown(m.key) && (!m.device || withReadings.has(m.key))),
  );
}

/** Turns a measurement on or off: at once, then saved. Each change starts from the last one,
 * so boxes ticked in quick succession all count. */
export function useToggleMetric() {
  const queryClient = useQueryClient();
  const save = useUpdateProfile();
  return {
    toggle: (key: string, on: boolean) => {
      const profile = queryClient.getQueryData<Profile>(["profile"]);
      if (!profile) return;
      const others = profile.hidden_metrics.filter((k) => k !== key);
      const hidden_metrics = on ? others : [...others, key];
      queryClient.setQueryData<Profile>(["profile"], { ...profile, hidden_metrics });
      save.mutate(
        { hidden_metrics },
        // Not saved: back to what the server has.
        { onError: () => queryClient.invalidateQueries({ queryKey: ["profile"] }) },
      );
    },
    error: save.error,
  };
}
