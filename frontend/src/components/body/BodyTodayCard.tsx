import { Anchor, Card, Group, Paper, SimpleGrid, Text } from "@mantine/core";
import { IconArrowDownRight, IconArrowRight, IconArrowUpRight } from "@tabler/icons-react";
import { Link } from "react-router";
import type { Metric, MetricLatest } from "../../api/client";
import { useMeasurementSummary, useMetrics } from "../../api/measurements";
import { useUnits } from "../../hooks/useUnits";
import { formatDayLabel, todayIso } from "../../lib/dates";
import { formatDisplayValue, formatMetric, metricDisplay } from "../../lib/metrics";
import { useShownMetrics } from "../../lib/shownMetrics";
import type { MassUnit } from "../../lib/units";

/** The trend's move over 30 days, with an arrow; coloured only where up or down is better. */
function Change({ latest, metric, unit }: { latest: MetricLatest; metric: Metric; unit: MassUnit }) {
  if (latest.change_30d === null) return null;
  const display = metricDisplay(metric.key, unit);
  const shown = Number(display.toDisplay(Math.abs(latest.change_30d)).toFixed(display.decimals));
  if (shown === 0) {
    return (
      <Group gap={2} c="dimmed">
        <IconArrowRight size={14} />
        <Text size="xs">Steady over 30 days</Text>
      </Group>
    );
  }
  const up = latest.change_30d > 0;
  const good = metric.better === "none" ? null : (metric.better === "up") === up;
  const Arrow = up ? IconArrowUpRight : IconArrowDownRight;
  return (
    <Group gap={2} c={good === null ? "dimmed" : good ? "teal.8" : "red.7"}>
      <Arrow size={14} />
      <Text size="xs">
        {up ? "+" : "−"}
        {formatDisplayValue(shown, display)} in 30 days
      </Text>
    </Group>
  );
}

/** Home's glance at body and recovery: each measurement's latest reading and its trend. */
export function BodyTodayCard() {
  const units = useUnits();
  const summary = useMeasurementSummary();
  const metrics = useMetrics();
  const { shown } = useShownMetrics();
  const rows = summary.data?.filter((s) => shown(s.metric)) ?? [];
  if (!rows.length || !metrics.data) return null;
  const today = todayIso();

  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" mb={6}>
        <Text fw={600}>Body and recovery</Text>
        <Anchor component={Link} to="/body" size="sm">
          Body
        </Anchor>
      </Group>
      <SimpleGrid cols={2} spacing="xs">
        {rows.map((latest) => {
          const metric = metrics.data.find((m) => m.key === latest.metric);
          if (!metric) return null;
          const display = metricDisplay(metric.key, units.mass);
          return (
            <Paper key={latest.metric} withBorder p="xs">
              <Text size="xs" c="dimmed" truncate>
                {metric.name}
              </Text>
              <Text fw={600}>{formatMetric(latest.latest_value, display)}</Text>
              <Text size="xs" c="dimmed">
                {latest.latest_date === today ? "Today" : formatDayLabel(latest.latest_date)}
              </Text>
              <Change latest={latest} metric={metric} unit={units.mass} />
            </Paper>
          );
        })}
      </SimpleGrid>
    </Card>
  );
}
