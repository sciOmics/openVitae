import {
  localStorageColorSchemeManager,
  MantineProvider,
  useComputedColorScheme,
} from "@mantine/core";
import { useEffect, useMemo, type ReactNode } from "react";
import { SCHEME_KEY, useAppearance } from "../lib/appearance";
import { chromeColor, cssVariablesResolver, makeTheme } from "../theme";

// Light, dark or the device's own, kept on this device (public/color-scheme.js reads it too).
const colorSchemeManager = localStorageColorSchemeManager({ key: SCHEME_KEY });

/** Keeps the browser bar and the status bar the colour of the header. */
function ChromeColor() {
  const { theme } = useAppearance();
  const dark = useComputedColorScheme("light") === "dark";
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", chromeColor(theme, dark));
  }, [theme, dark]);
  return null;
}

/** Mantine, in the look chosen. */
export function Themed({ children }: { children: ReactNode }) {
  const { theme } = useAppearance();
  const mantineTheme = useMemo(() => makeTheme(theme), [theme]);
  return (
    <MantineProvider
      theme={mantineTheme}
      colorSchemeManager={colorSchemeManager}
      defaultColorScheme="auto"
      cssVariablesResolver={cssVariablesResolver}
    >
      <ChromeColor />
      {children}
    </MantineProvider>
  );
}

