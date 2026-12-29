/**
 * Keeping what mustn't be lost (a workout under way, changes not yet sent) on this device.
 *
 * The browser gives the app a few megabytes. The offline copy of the app's data shares them, and
 * can be fetched again, so it makes way when they run out. If there's still no room, the app
 * says so: what's open is kept only for as long as the app stays open.
 */
import { useSyncExternalStore } from "react";

/** Where offlineCache.ts keeps its copy. */
export const CACHE_KEY = "openvitae.cache";

const listeners = new Set<() => void>();
let full = false;

function setFull(next: boolean): void {
  if (next === full) return;
  full = next;
  listeners.forEach((listener) => listener());
}

/** Store ``value`` under ``key``, making room if need be. Returns whether it was stored. */
export function keep(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    setFull(false);
    return true;
  } catch {
    // Full, most likely; or no storage at all (some private modes).
  }
  try {
    if (localStorage.getItem(CACHE_KEY) === null) throw new Error("nothing to make room with");
    localStorage.removeItem(CACHE_KEY);
    localStorage.setItem(key, value);
    setFull(false);
    return true;
  } catch {
    setFull(true);
    return false;
  }
}

/** Whether the last thing that mattered couldn't be stored. */
export function useStorageFull(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => full,
  );
}
