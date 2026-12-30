import type { Activity } from "../api/client";
import { matTiles } from "./matSession";
import {
  celsiusToUnit,
  formatDistance,
  formatDuration,
  formatPace,
  formatSpeed,
  temperatureSymbol,
  type DistanceUnit,
  type TemperatureUnit,
} from "./units";

export type Stat = { label: string; value: string };

// Steps per minute on foot; pedal revolutions per minute on a bike.
const FOOT_TYPES = new Set(["run", "trail_run", "treadmill_run", "walk", "hike"]);

/** The numbers worth a tile, in reading order; anything not recorded is left out. */
export function activityStats(
  activity: Activity,
  units: { distance: DistanceUnit; temperature: TemperatureUnit },
  showSpeed: boolean,
): Stat[] {
  const stats: Stat[] = [];
  const add = (label: string, value: string | false | null | undefined) => {
    if (value) stats.push({ label, value });
  };
  const time = activity.moving_s ?? activity.duration_s;
  add("Distance", activity.distance_m != null && formatDistance(activity.distance_m, units.distance));
  add(activity.moving_s != null ? "Moving time" : "Time", time != null && formatDuration(time));
  if (activity.distance_m && time) {
    add(
      showSpeed ? "Speed" : "Pace",
      showSpeed
        ? formatSpeed(activity.distance_m / time, units.distance)
        : formatPace(time / (activity.distance_m / 1000), units.distance),
    );
  }
  if (activity.duration_s != null && activity.moving_s != null) {
    // Elapsed time only tells you something when you stopped along the way.
    if (activity.duration_s - activity.moving_s >= 60) add("Elapsed", formatDuration(activity.duration_s));
  }
  const gain = activity.elevation_gain_m;
  const loss = activity.elevation_loss_m;
  if (gain != null && loss != null) {
    add("Climb / descent", `${Math.round(gain)} / ${Math.round(loss)} m`);
  } else {
    add("Climb", gain != null && `${Math.round(gain)} m`);
  }
  add("Avg heart rate", activity.avg_hr != null && `${activity.avg_hr} bpm`);
  add("Max heart rate", activity.max_hr != null && `${activity.max_hr} bpm`);
  add("Recovery HR", activity.recovery_hr != null && `−${activity.recovery_hr} bpm`);
  add(
    "Cadence",
    activity.avg_cadence != null &&
      `${activity.avg_cadence} ${FOOT_TYPES.has(activity.type) ? "spm" : "rpm"}`,
  );
  add("Calories", activity.calories != null && `${activity.calories} kcal`);
  // What the watch worked out about the effort (Garmin's training effect is 0 to 5).
  const extra = activity.extra as Record<string, unknown>;
  const number = (key: string) => (typeof extra[key] === "number" ? (extra[key] as number) : null);
  const aerobic = number("aerobic_effect");
  const anaerobic = number("anaerobic_effect");
  const load = number("training_load");
  add("Aerobic effect", aerobic != null && aerobic.toFixed(1));
  add("Anaerobic effect", anaerobic != null && anaerobic.toFixed(1));
  add("Training load", load != null && String(Math.round(load)));
  for (const tile of matTiles(extra)) add(tile.label, tile.value);
  add("Effort", activity.rpe != null && `RPE ${activity.rpe}`);
  add(
    "Temperature",
    activity.temperature_c != null &&
      `${Math.round(celsiusToUnit(activity.temperature_c, units.temperature))}${temperatureSymbol(units.temperature)}`,
  );
  add("Humidity", activity.humidity_pct != null && `${Math.round(activity.humidity_pct)}%`);
  return stats;
}
