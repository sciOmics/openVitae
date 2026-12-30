import { Group, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";

/** The clash check's warning under a planned workout: heavy legs too close to a key run. */
export function ClashNote({ text }: { text: string }) {
  return (
    <Group gap={4} wrap="nowrap" align="flex-start" c="var(--mantine-color-yellow-light-color)">
      <IconAlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
      <Text size="xs" c="inherit" lineClamp={2}>
        {text}
      </Text>
    </Group>
  );
}
