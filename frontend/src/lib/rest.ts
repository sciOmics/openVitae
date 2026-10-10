/** Rest between sets: the length the user prefers (remembered on this device) and end times. */

const STORAGE_KEY = "openvitae.rest-seconds";
const DEFAULT_REST_SECONDS = 90;
const MIN_REST_SECONDS = 15;

export function preferredRest(): number {
  try {
    return Number(localStorage.getItem(STORAGE_KEY)) || DEFAULT_REST_SECONDS;
  } catch {
    return DEFAULT_REST_SECONDS;
  }
}

/** Nudge the remembered rest length, e.g. +15 or -15 seconds. */
export function adjustPreferredRest(by: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(Math.max(MIN_REST_SECONDS, preferredRest() + by)));
  } catch {
    // not remembered; the timer still works for this session
  }
}

/** The time, in milliseconds, ``seconds`` from now (at least the minimum rest). */
export function restEndsAt(seconds: number = preferredRest()): number {
  return Date.now() + Math.max(MIN_REST_SECONDS, seconds) * 1000;
}
