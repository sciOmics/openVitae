import { Anchor, Group, Progress, Stack, Text } from "@mantine/core";
import { Link } from "react-router";
import { useChartTheme } from "../../hooks/useChartTheme";
import { timeInZones, type Columns } from "../../lib/streams";
import { formatDuration } from "../../lib/units";

/** Time in each heart-rate zone, highest zone first, as bars of the time with a heart rate. */
export function HeartRateZones({
  columns,
  maxHr,
}: {
  columns: Columns;
  maxHr: { bpm: number; estimated: boolean } | null;
}) {
  const theme = useChartTheme();
  if (!maxHr) {
    return (
      <Text size="sm" c="dimmed">
        Add your maximum heart rate (or your birth date) in{" "}
        <Anchor component={Link} to="/settings/profile" inherit>
          Settings
        </Anchor>{" "}
        to see time in heart-rate zones.
      </Text>
    );
  }
  const zones = timeInZones(columns, maxHr.bpm);
  const total = zones.reduce((sum, z) => sum + z.seconds, 0);
  if (total === 0) return null;
  return (
    <Stack gap="xs">
      {[...zones].reverse().map((zone) => {
        const share = (zone.seconds / total) * 100;
        const range = zone.high == null ? `${zone.low}+` : `${zone.low}–${zone.high}`;
        return (
          <div key={zone.zone}>
            <Group justify="space-between" gap="xs" wrap="nowrap">
              <Text size="sm">
                Zone {zone.zone} · {zone.name}{" "}
                <Text span size="xs" c="dimmed">
                  {range} bpm
                </Text>
              </Text>
              <Text size="sm" style={{ fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>
                {formatDuration(zone.seconds)}{" "}
                <Text span size="xs" c="dimmed">
                  {Math.round(share)}%
                </Text>
              </Text>
            </Group>
            <Progress
              value={share}
              color={theme.accent}
              size="sm"
              aria-label={`Zone ${zone.zone}: ${Math.round(share)}% of the time`}
            />
          </div>
        );
      })}
      <Text size="xs" c="dimmed">
        Zones are shares of your maximum heart rate, {maxHr.bpm} bpm
        {maxHr.estimated ? " (estimated from your age; set it in Settings)" : ""}.
      </Text>
    </Stack>
  );
}
