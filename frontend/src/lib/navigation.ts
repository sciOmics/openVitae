/** Whether a screen's address is `path` or one of its sub-screens (`/workouts/new` is in `/workouts`). */
function within(pathname: string, path: string): boolean {
  if (path === "/") return pathname === "/";
  return pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * Which navigation entry to light up for `pathname`: the one with the closest match among
 * each entry's paths, so the exercise library (`/workouts/exercises`) lights up itself, not
 * Workouts. Returns the entry's index, or -1 when none matches.
 */
export function activeEntry(entries: string[][], pathname: string): number {
  let best = -1;
  let bestLength = -1;
  entries.forEach((paths, index) => {
    for (const path of paths) {
      if (within(pathname, path) && path.length > bestLength) {
        best = index;
        bestLength = path.length;
      }
    }
  });
  return best;
}
