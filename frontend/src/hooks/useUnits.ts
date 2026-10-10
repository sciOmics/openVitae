import { useProfile } from "../api/profile";
import type { WeekStart } from "../lib/dates";
import type { DistanceUnit, MassUnit, TemperatureUnit } from "../lib/units";

/** The signed-in user's display units. Falls back to metric while the profile loads. */
export function useUnits() {
  const profile = useProfile().data;
  return {
    ready: profile !== undefined,
    distance: (profile?.distance_unit ?? "km") as DistanceUnit,
    mass: (profile?.weight_unit ?? "kg") as MassUnit,
    lifting: (profile?.lifting_unit ?? "kg") as MassUnit,
    temperature: (profile?.temperature_unit ?? "c") as TemperatureUnit,
    weekStart: (profile?.week_start ?? "monday") as WeekStart,
  };
}
