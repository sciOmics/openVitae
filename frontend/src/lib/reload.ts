/**
 * Screens load on demand, from files named after their contents. When openVitae is updated while
 * the app is open, the files of screens not yet opened are gone from the server: reloading gets
 * the new version.
 */
const RELOADED_AT_KEY = "openvitae.reloaded-at";
// A reload that happened this recently didn't help, so the error is shown instead.
const RETRY_AFTER_MS = 10_000;

/** Whether an error comes from a screen's file that couldn't be loaded. */
export function isStaleScreen(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  // Chrome, Firefox and Safari word it differently.
  return /dynamically imported module|Importing a module script failed|Unable to preload/i.test(message);
}

/** Reload for the new version, unless that was just tried. Returns whether it reloads. */
export function reloadForUpdate(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOADED_AT_KEY));
    if (last && Date.now() - last < RETRY_AFTER_MS) return false;
    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  } catch {
    // No storage: reload anyway.
  }
  window.location.reload();
  return true;
}
