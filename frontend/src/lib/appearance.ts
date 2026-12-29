import { useSyncExternalStore } from "react";
import { isThemeName, type ThemeName } from "../theme";

/**
 * The look of the app. It follows the person (it's part of their profile), and this device keeps
 * the last one too, so the app starts in it, signed in or not, before the profile has loaded.
 * Light or dark is per device instead (Mantine keeps it, under SCHEME_KEY).
 */
export type Appearance = { theme: ThemeName; disciplineColors: boolean };

// public/color-scheme.js reads these too, before the app starts.
export const SCHEME_KEY = "openvitae-color-scheme";
const THEME_KEY = "openvitae-theme";
const COLORS_KEY = "openvitae-discipline-colors";

function stored(): Appearance {
  try {
    const theme = localStorage.getItem(THEME_KEY);
    return {
      theme: isThemeName(theme) ? theme : "vitae",
      disciplineColors: localStorage.getItem(COLORS_KEY) !== "off",
    };
  } catch {
    return { theme: "vitae", disciplineColors: true };
  }
}

let current = stored();
const listeners = new Set<() => void>();

/** Marks the page for the discipline colours (global.css colours by this). */
function mark(appearance: Appearance) {
  document.documentElement.toggleAttribute("data-discipline-colors", appearance.disciplineColors);
}
mark(current);

export function setAppearance(next: Appearance) {
  if (next.theme === current.theme && next.disciplineColors === current.disciplineColors) return;
  current = next;
  try {
    localStorage.setItem(THEME_KEY, next.theme);
    localStorage.setItem(COLORS_KEY, next.disciplineColors ? "on" : "off");
  } catch {
    // Private browsing with storage off: the look still changes, until the app is closed.
  }
  mark(next);
  listeners.forEach((listener) => listener());
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
