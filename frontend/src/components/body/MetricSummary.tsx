import { Group, Paper, SimpleGrid, Text } from "@mantine/core";
import { IconArrowDownRight, IconArrowRight, IconArrowUpRight } from "@tabler/icons-react";
import type { Metric, SeriesPoint } from "../../api/client";
import { addDays, formatDayLabel } from "../../lib/dates";
import { bmi, formatDisplayValue, formatMetric, type MetricDisplay } from "../../lib/metrics";

function Tile({ label, value, detail }: { label: string; value: string; detail?: React.ReactNode }) {
  return (
    <Paper withBorder p="sm">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600} size="lg">
        {value}
      </Text>
      {detail && (
        <Text size="xs" c="dimmed" component="div">
          {detail}
        </Text>
      )}
    </Paper>
  );
}

/** Trend value at or before ``date``, from points in time order. */
function trendOn(points: SeriesPoint[], date: string): number | undefined {
  let found: number | undefined;
  for (const point of points) {
    if (point.date > date) break;
    found = point.trend;
  }
  return found;
}

/** Signed change with an arrow; coloured only when the metric has a better direction. */
function Change({
  delta,
  better,
  display,
}: {
  delta: number;
  better: Metric["better"];
  display: MetricDisplay;
}) {
  const shown = Number(display.toDisplay(Math.abs(delta)).toFixed(display.decimals));
  if (shown === 0) {
    return (
      <Group gap={2} c="dimmed">
        <IconArrowRight size={16} />
        <Text fw={600} size="lg">
          No change
        </Text>
      </Group>
    );
  }
  const up = delta > 0;
  const good = better === "none" ? null : (better === "up") === up;
  const color = good === null ? undefined : good ? "teal.8" : "red.7";
  const Arrow = up ? IconArrowUpRight : IconArrowDownRight;
  return (
    <Group gap={2} c={color}>
      <Arrow size={18} />
      <Text fw={600} size="lg">
        {up ? "+" : "−"}
        {formatDisplayValue(shown, display)}
      </Text>
    </Group>
  );
}

/** Headline numbers for one metric: latest reading, trend, 30-day change and BMI for weight. */
export function MetricSummary({
  metric,
  points,
  display,
  heightM,
}: {
  metric: Metric;
  points: SeriesPoint[];
  display: MetricDisplay;
  heightM: number | null;
}) {
  const latest = points.at(-1);
  if (!latest) return null;
  const monthAgo = trendOn(points, addDays(latest.date, -30));
  const firstDate = points[0].date;

  return (
    <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
      <Tile
        label="Latest reading"
        value={formatMetric(latest.value, display)}
        detail={formatDayLabel(latest.date)}
      />
      <Tile label="Trend" value={formatMetric(latest.trend, display)} detail="Smoothed" />
      <Paper withBorder p="sm">
        <Text size="xs" c="dimmed">
          30-day change
        </Text>
        {monthAgo !== undefined && firstDate <= addDays(latest.date, -30) ? (
          <>
            <Change delta={latest.trend - monthAgo} better={metric.better} display={display} />
            <Text size="xs" c="dimmed">
              In the trend
            </Text>
          </>
        ) : (
          <Text size="sm" c="dimmed" mt={4}>
            Needs a month of readings
          </Text>
        )}
      </Paper>
      {metric.key === "body_weight" && heightM ? (
        <Tile label="BMI" value={bmi(latest.trend, heightM).toFixed(1)} detail="From the trend" />
      ) : null}
    </SimpleGrid>
  );
}
