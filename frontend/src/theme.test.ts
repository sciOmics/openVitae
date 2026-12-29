import { describe, expect, it } from "vitest";
import { makeTheme, mix, THEME_NAMES, THEMES } from "./theme";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe("themes", () => {
  it.each(THEME_NAMES)("%s: text, muted text and the primary read on both schemes", (name) => {
    const theme = THEMES[name];
    for (const [scheme, t] of [
      ["light", theme.light],
      ["dark", theme.dark],
    ] as const) {
      for (const behind of [t.bg, t.surface]) {
        expect(contrast(t.text, behind), `${scheme} text`).toBeGreaterThanOrEqual(7);
        expect(contrast(t.muted, behind), `${scheme} muted`).toBeGreaterThanOrEqual(4.5);
      }
      const primary = theme.primary[theme.primaryShade[scheme]];
      const on = scheme === "dark" ? theme.onPrimaryDark : "#FFFFFF";
      expect(contrast(primary, on), `${scheme} on primary`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(THEME_NAMES)("%s: each discipline's colour reads on the cards", (name) => {
    const disciplines = makeTheme(name).other!.disciplines as Record<string, string[]>;
    for (const [key, [light, dark, lightTint, darkTint]] of Object.entries(disciplines)) {
      expect(contrast(light, THEMES[name].light.surface), `${key} light`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark, THEMES[name].dark.surface), `${key} dark`).toBeGreaterThanOrEqual(4.5);
      // On its own tint too, as in the activity tiles (an icon: 3:1).
      expect(contrast(light, lightTint), `${key} light tile`).toBeGreaterThanOrEqual(3);
      expect(contrast(dark, darkTint), `${key} dark tile`).toBeGreaterThanOrEqual(3);
    }
  });

  it("mixes colours", () => {
    expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(mix("#102030", "#102030", 0.3)).toBe("#102030");
  });
});
