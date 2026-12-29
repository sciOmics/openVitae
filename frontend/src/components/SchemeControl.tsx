import { Center, SegmentedControl, useMantineColorScheme, type MantineSize } from "@mantine/core";
import { IconDeviceMobile, IconMoon, IconSun } from "@tabler/icons-react";

const OPTIONS = [
  { value: "auto", label: "System", icon: IconDeviceMobile },
  { value: "light", label: "Light", icon: IconSun },
  { value: "dark", label: "Dark", icon: IconMoon },
] as const;

/** Light, dark, or whatever the device is set to. Kept on this device only: a phone in the dark
 * and a desk screen in daylight can differ. */
export function SchemeControl({ size = "sm" }: { size?: MantineSize }) {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  return (
    <SegmentedControl
      fullWidth
      size={size}
      aria-label="Light or dark"
      value={colorScheme}
      onChange={(value) => setColorScheme(value as (typeof OPTIONS)[number]["value"])}
      data={OPTIONS.map(({ value, label, icon: Icon }) => ({
        value,
        label: (
          <Center style={{ gap: 6 }}>
            <Icon size={16} />
            <span>{label}</span>
          </Center>
        ),
      }))}
    />
  );
}
