import { Paper, SimpleGrid, Text } from "@mantine/core";
import type { Stat } from "../../lib/activityStats";

export function ActivityStats({ stats }: { stats: Stat[] }) {
  if (stats.length === 0) return null;
  return (
    <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="xs">
      {stats.map((stat) => (
        <Paper key={stat.label} withBorder radius="md" px="sm" py={6}>
          <Text size="xs" c="dimmed">
            {stat.label}
          </Text>
          <Text fw={600} size="lg" style={{ fontVariantNumeric: "tabular-nums" }}>
            {stat.value}
          </Text>
        </Paper>
      ))}
    </SimpleGrid>
  );
}
