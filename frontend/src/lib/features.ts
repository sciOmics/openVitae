import { useQueryClient } from "@tanstack/react-query";
import { useProfile, useUpdateProfile } from "../api/profile";
import type { Profile } from "../api/client";

/** A part of the app that can be hidden: its screens leave the menus and its background work
 * stops (the server's api/profile.py says which). Its data is kept. */
export type Feature = Profile["hidden_features"][number];

export type FeatureGroup = "Training" | "Health" | "Connections";

export const FEATURES: { key: Feature; label: string; description: string; group: FeatureGroup }[] = [
  { key: "plan", label: "Plan", description: "Planned workouts, the weekly schedule and Today", group: "Training" },
  { key: "running", label: "Running insights", description: "Race predictions, zones, records and best efforts", group: "Training" },
  { key: "races", label: "Races", description: "Countdowns, results and fueling plans", group: "Training" },
  { key: "martial_arts", label: "Martial arts", description: "Mat time, ranks, techniques and class plans", group: "Training" },
  { key: "gear", label: "Gear", description: "Shoes, their mileage and retirement alerts", group: "Training" },
  { key: "fuel", label: "Fuel", description: "Gels, chews and drinks for long efforts", group: "Training" },
  { key: "food", label: "Food", description: "What you eat, recipes and energy balance", group: "Health" },
  { key: "supplements", label: "Supplements", description: "What you take, and your streaks", group: "Health" },
  { key: "journal", label: "Journal", description: "Entries, aches, injuries and illness", group: "Health" },
  { key: "goals", label: "Goals", description: "Targets and milestones", group: "Health" },
  { key: "coach", label: "Coach", description: "Questions, weekly reviews, plan drafts and photos", group: "Connections" },
  { key: "garmin", label: "Garmin Connect", description: "Syncing activities and readings", group: "Connections" },
];

export function featureLabel(key: Feature): string {
  return FEATURES.find((f) => f.key === key)?.label ?? key;
}

/** Which parts of the app are on. Everything is, until the profile has loaded. */
export function useFeatures() {
  const hidden = useProfile().data?.hidden_features ?? [];
  return {
    hidden,
    /** Whether ``feature`` is on (always, without one). */
    on: (feature?: Feature) => !feature || !hidden.includes(feature),
  };
}

/** Turns a part of the app on or off: at once, then saved. Each change starts from the last
 * one, so switches flipped in quick succession all count. */
export function useToggleFeature() {
  const queryClient = useQueryClient();
  const save = useUpdateProfile();
  return {
    toggle: (feature: Feature, on: boolean) => {
      const profile = queryClient.getQueryData<Profile>(["profile"]);
      if (!profile) return;
      const others = profile.hidden_features.filter((f) => f !== feature);
      const hidden_features = on ? others : [...others, feature];
      queryClient.setQueryData<Profile>(["profile"], { ...profile, hidden_features });
      save.mutate(
        { hidden_features },
        // Not saved: back to what the server has.
        { onError: () => queryClient.invalidateQueries({ queryKey: ["profile"] }) },
      );
    },
    saving: save.isPending,
    error: save.error,
  };
}
