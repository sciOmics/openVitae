/** Rest between sets: how long, and when it ends. */

const MIN_REST_SECONDS = 15;

/** The rest after a set of an exercise, in seconds: its own, else the account's (0 is none). */
export function restSeconds(exercise: { rest_s?: number | null }, usual: number): number {
  return exercise.rest_s ?? usual;
}

/** The time, in milliseconds, ``seconds`` from now (at least the minimum rest), or null for
 * no rest at all. */
export function restEndsAt(seconds: number, now: number = Date.now()): number | null {
  if (seconds <= 0) return null;
  return now + Math.max(MIN_REST_SECONDS, seconds) * 1000;
}

/**
 * The end of a rest after a nudge of ``by`` seconds. Less never makes a rest longer: at most it
 * ends now. More, once a rest is over, is that much from now.
 */
export function nudgedEnd(until: number, by: number, now: number = Date.now()): number {
  if (by > 0) return Math.max(until, now) + by * 1000;
  return Math.max(until + by * 1000, now);
}

/** Rest lengths to pick from, in seconds; 0 is none. */
export const REST_CHOICES = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];

/** "Off", "45 s", "1 min 30 s", "3 min". */
export function restLabel(seconds: number): string {
  if (seconds <= 0) return "Off";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (!minutes) return `${rest} s`;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}
