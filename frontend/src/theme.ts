import {
  createTheme,
  defaultVariantColorsResolver,
  type CSSVariablesResolver,
  type MantineColorsTuple,
  type MantineThemeOverride,
} from "@mantine/core";

export type ThemeName = "vitae" | "ember" | "midnight" | "chalk";

/** The colours of one scheme (light or dark) of a theme. */
export type Tokens = {
  /** Behind everything. */
  bg: string;
  /** Cards, the header and the tab bar. */
  surface: string;
  /** Hovered rows and the tracks of switches and segmented controls. */
  raised: string;
  border: string;
  text: string;
  heading: string;
  muted: string;
};

type Direction = {
  label: string;
  /** One line on how it feels, for the picker. */
  mood: string;
  primary: MantineColorsTuple;
  primaryShade: { light: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; dark: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 };
  /** Text on the filled primary in the dark scheme, which is light (white, in the light one). */
  onPrimaryDark: string;
  light: Tokens;
  dark: Tokens;
};

/**
 * The four looks. Every filled primary passes 4.5:1 against the text Mantine puts on it, and
 * muted text passes 4.5:1 on both the background and the cards.
 */
export const THEMES: Record<ThemeName, Direction> = {
  vitae: {
    label: "Vitae",
    mood: "Calm teal, warm greys",
    primary: [
      "#E6FBF4",
      "#C2F3E2",
      "#95E8CD",
      "#62DBB5",
      "#2FCB98",
      "#16B884",
      "#0EA376",
      "#0B8F6A",
      "#087A5A",
      "#05634A",
    ],
    primaryShade: { light: 8, dark: 4 },
    onPrimaryDark: "#04231A",
    light: {
      bg: "#F6F8F7",
      surface: "#FFFFFF",
      raised: "#EEF2F0",
      border: "#DDE3E0",
      text: "#101614",
      heading: "#101614",
      muted: "#5C6864",
    },
    dark: {
      bg: "#121716",
      surface: "#1B2120",
      raised: "#232B29",
      border: "#2E3835",
      text: "#E7EDEB",
      heading: "#F4F8F6",
      muted: "#97A39F",
    },
  },
  ember: {
    label: "Ember",
    mood: "Coral and charcoal, race-day energy",
    primary: [
      "#FFF0EB",
      "#FFD9CE",
      "#FFB6A1",
      "#FF9071",
      "#FF7452",
      "#F65D3B",
      "#E8492C",
      "#C93A21",
      "#A42F1B",
      "#7E2414",
    ],
    primaryShade: { light: 7, dark: 4 },
    onPrimaryDark: "#2A0A03",
    light: {
      bg: "#FBF8F5",
      surface: "#FFFFFF",
      raised: "#F3EEE9",
      border: "#E6DED6",
      text: "#1B1714",
      heading: "#1B1714",
      muted: "#6F6660",
    },
    dark: {
      bg: "#141211",
      surface: "#1E1B19",
      raised: "#282422",
      border: "#35302C",
      text: "#F1ECE8",
      heading: "#FAF6F3",
      muted: "#A39A93",
    },
  },
  midnight: {
    label: "Midnight",
    mood: "Indigo, with true black for a phone at night",
    primary: [
      "#EEEEFF",
      "#D6D6FF",
      "#B4B4FF",
      "#9E9EFF",
      "#8C8CFF",
      "#6E6EF2",
      "#4C4CE0",
      "#3B3BC0",
      "#2F2F99",
      "#232373",
    ],
    primaryShade: { light: 6, dark: 4 },
    onPrimaryDark: "#0A0A2E",
    light: {
      bg: "#F7F7FB",
      surface: "#FFFFFF",
      raised: "#EFEFF6",
      border: "#DEDEEA",
      text: "#111122",
      heading: "#111122",
      muted: "#5D5D75",
    },
    dark: {
      bg: "#000000",
      surface: "#0E0E14",
      raised: "#17171F",
      border: "#24242F",
      text: "#EDEDF7",
      heading: "#F7F7FF",
      muted: "#9494AD",
    },
  },
  chalk: {
    label: "Chalk",
    mood: "Gym minimal: monochrome and one lime",
    primary: [
      "#F7FEE7",
      "#ECFCCB",
      "#D9F99D",
      "#C6F432",
      "#A3E635",
      "#84CC16",
      "#65A30D",
      "#4D7C0F",
      "#3F6212",
      "#365314",
    ],
    primaryShade: { light: 8, dark: 3 },
    onPrimaryDark: "#151A05",
    light: {
      bg: "#F4F4F2",
      surface: "#FFFFFF",
      raised: "#EBEBE8",
      border: "#D9D9D4",
      text: "#121212",
      heading: "#121212",
      muted: "#62625E",
    },
    dark: {
      bg: "#101010",
      surface: "#191919",
      raised: "#222222",
      border: "#2E2E2E",
      text: "#F2F2F2",
      heading: "#FFFFFF",
      muted: "#9C9C98",
    },
  },
};

export const THEME_NAMES = Object.keys(THEMES) as ThemeName[];

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === "string" && value in THEMES;
}

export type Discipline = "run" | "strength" | "martial" | "mobility" | "body" | "food" | "cardio";

/** A colour per discipline, shared by the themes: [light, dark, light tint, dark tint]. Each
 * passes 4.5:1 on its scheme's cards. */
const DISCIPLINES: Record<Discipline, [string, string, string, string]> = {
  run: ["#1971C2", "#5AA9F5", "#E3F0FC", "#14283D"],
  strength: ["#C2410C", "#FF9452", "#FDEDE4", "#3A2112"],
  martial: ["#C2255C", "#F57AA6", "#FBE7EF", "#3A1626"],
  mobility: ["#6741D9", "#A98BFF", "#EFEAFD", "#271F45"],
  body: ["#087A5A", "#2FCB98", "#E3F7F0", "#123A30"],
  food: ["#4A7A0B", "#A3DA4B", "#EEF6DF", "#243312"],
  cardio: ["#0B7285", "#4FCDE0", "#E1F5F8", "#11323A"],
};
// Orange strength would sit too close to Ember's coral: it's amber there.
const EMBER_STRENGTH: [string, string, string, string] = ["#B35C00", "#FFC633", "#FFF4DB", "#3A2C0C"];

function disciplineColors(name: ThemeName): Record<Discipline, [string, string, string, string]> {
  return name === "ember" ? { ...DISCIPLINES, strength: EMBER_STRENGTH } : DISCIPLINES;
}

function channels(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/** ``a`` moved ``t`` of the way to ``b`` (both #RRGGBB). */
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [channels(a), channels(b)];
  return `#${x
    .map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

/** Mantine's grey scale (used by the light scheme) in the theme's own greys. */
function grays(t: Tokens): MantineColorsTuple {
  return [
    t.bg,
    t.raised,
    mix(t.raised, t.border, 0.5),
    t.border,
    mix(t.border, t.muted, 0.2),
    mix(t.border, t.muted, 0.55),
    t.muted,
    mix(t.muted, t.text, 0.4),
    mix(t.muted, t.text, 0.7),
    t.text,
  ];
}

/** Mantine's dark scale (0 is text, 7 the background) in the theme's own darks. */
function darks(t: Tokens): MantineColorsTuple {
  return [
    t.text,
    mix(t.text, t.muted, 0.5),
    t.muted,
    mix(t.muted, t.border, 0.45),
    t.border,
    t.raised,
    t.surface,
    t.bg,
    mix(t.bg, "#000000", 0.3),
    mix(t.bg, "#000000", 0.6),
  ];
}

/** The Mantine theme for one of the looks. */
export function makeTheme(name: ThemeName): MantineThemeOverride {
  const direction = THEMES[name];
  return createTheme({
    primaryColor: "primary",
    primaryShade: direction.primaryShade,
    // Text on other filled colours is black or white, whichever reads better.
    autoContrast: true,
    // Mantine works out the text on a filled colour once, for the light scheme: the primary's is
    // set per scheme instead (the dark schemes' primaries are light).
    variantColorResolver: (input) => {
      const colors = defaultVariantColorsResolver(input);
      const primary = !input.color || input.color === "primary";
      return primary && input.variant === "filled"
        ? { ...colors, color: "var(--mantine-primary-color-contrast)" }
        : colors;
    },
    colors: { primary: direction.primary, gray: grays(direction.light), dark: darks(direction.dark) },
    defaultRadius: "md",
    respectReducedMotion: true,
    other: {
      name,
      light: direction.light,
      dark: direction.dark,
      onPrimaryDark: direction.onPrimaryDark,
      disciplines: disciplineColors(name),
    },
  });
}

/** Colours Mantine has no variable for, and the ones it has that the theme sets differently. */
export const cssVariablesResolver: CSSVariablesResolver = (theme) => {
  const other = theme.other as {
    light: Tokens;
    dark: Tokens;
    onPrimaryDark: string;
    disciplines: Record<Discipline, [string, string, string, string]>;
  };
  const scheme = (t: Tokens, dark: boolean) => {
    const vars: Record<string, string> = {
      "--ov-bg": t.bg,
      "--ov-surface": t.surface,
      "--ov-raised": t.raised,
      // Cards, the header and the tab bar sit on the background.
      "--mantine-color-body": t.surface,
      "--mantine-color-text": t.text,
      "--mantine-color-bright": t.heading,
      "--mantine-color-dimmed": t.muted,
      "--mantine-color-default-border": t.border,
      "--mantine-color-default-hover": t.raised,
      "--mantine-primary-color-contrast": dark ? other.onPrimaryDark : "#FFFFFF",
    };
    if (dark) {
      // Grey badges and tints: a step up from the cards, not a hole in them.
      vars["--mantine-color-gray-light"] = t.raised;
      vars["--mantine-color-gray-light-hover"] = mix(t.raised, t.border, 0.6);
      vars["--mantine-color-gray-light-color"] = mix(t.text, t.muted, 0.4);
    }
    for (const [key, [light, darkColor, lightTint, darkTint]] of Object.entries(other.disciplines)) {
      vars[`--ov-${key}`] = dark ? darkColor : light;
      vars[`--ov-${key}-tint`] = dark ? darkTint : lightTint;
    }
    return vars;
  };
  return { variables: {}, light: scheme(other.light, false), dark: scheme(other.dark, true) };
};

/** The colour of the browser bar and the status bar: the header's. */
export function chromeColor(name: ThemeName, dark: boolean): string {
  return dark ? THEMES[name].dark.surface : THEMES[name].light.surface;
}
