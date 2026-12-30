import {
  Box,
  Card,
  Group,
  Input,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  UnstyledButton,
  useComputedColorScheme,
} from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useChangeAppearance } from "../../hooks/useChangeAppearance";
import { useAppearance } from "../../lib/appearance";
import { THEME_NAMES, THEMES, type ThemeName } from "../../theme";
import { SchemeControl } from "../SchemeControl";
import { CardTitle } from "./CardTitle";

/** A small picture of the theme in the scheme in use: a card on the background, with a button. */
function Preview({ name, dark }: { name: ThemeName; dark: boolean }) {
  const theme = THEMES[name];
  const t = dark ? theme.dark : theme.light;
  const primary = theme.primary[dark ? theme.primaryShade.dark : theme.primaryShade.light];
  return (
    <Box
      aria-hidden
      style={{ background: t.bg, borderRadius: 8, padding: 8, border: `1px solid ${t.border}` }}
    >
      <Box style={{ background: t.surface, borderRadius: 6, padding: 8, border: `1px solid ${t.border}` }}>
        <Box style={{ height: 6, width: "70%", borderRadius: 3, background: t.heading }} />
        <Box style={{ height: 4, width: "45%", borderRadius: 2, background: t.muted, marginTop: 6 }} />
        <Box style={{ height: 14, width: 44, borderRadius: 7, background: primary, marginTop: 10 }} />
      </Box>
    </Box>
  );
}

export function AppearanceCard() {
  const appearance = useAppearance();
  const change = useChangeAppearance();
  const dark = useComputedColorScheme("light") === "dark";
  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle>Appearance</CardTitle>
        <Input.Wrapper label="Light or dark" description="On this device">
          <Box mt={6}>
            <SchemeControl />
          </Box>
        </Input.Wrapper>
        <Input.Wrapper label="Theme" description="On every device you sign in on">
          <SimpleGrid cols={{ base: 2, xs: 4 }} mt={6} role="radiogroup" aria-label="Theme">
            {THEME_NAMES.map((name) => {
              const chosen = appearance.theme === name;
              return (
                <UnstyledButton
                  key={name}
                  role="radio"
                  aria-checked={chosen}
                  onClick={() => change({ theme: name })}
                  p={6}
                  style={{
                    borderRadius: "var(--mantine-radius-md)",
                    outline: chosen ? "2px solid var(--mantine-primary-color-filled)" : undefined,
                  }}
                >
                  <Stack gap={6}>
                    <Preview name={name} dark={dark} />
                    <Group gap={4} wrap="nowrap">
                      {chosen && <IconCheck size={14} />}
                      <Text size="sm" fw={600}>
                        {THEMES[name].label}
                      </Text>
                    </Group>
                    <Text size="xs" c="dimmed" lh={1.3}>
                      {THEMES[name].mood}
                    </Text>
                  </Stack>
                </UnstyledButton>
              );
            })}
          </SimpleGrid>
        </Input.Wrapper>
        <Switch
          label="A colour per discipline"
          description="Running, strength, martial arts, mobility and other cardio each in their own"
          checked={appearance.disciplineColors}
          onChange={(event) => change({ disciplineColors: event.currentTarget.checked })}
        />
      </Stack>
    </Card>
  );
}
