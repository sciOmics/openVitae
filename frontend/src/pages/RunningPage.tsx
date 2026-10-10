import {
  Alert,
  Anchor,
  Card,
  Center,
  Container,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { EfficiencyPoint, RunningWeek } from "../api/client";
import { useRunningInsights } from "../api/insights";
import { EChart, type ChartOption } from "../components/charts/EChart";
import { useChartTheme } from "../hooks/useChartTheme";
import { useUnits } from "../hooks/useUnits";
import { addDays, formatDayLabel, formatShortDate, todayIso } from "../lib/dates";
import { dayTime } from "../lib/insights";
import { formatDistance, formatDuration, formatPace, metresToUnit, type DistanceUnit } from "../lib/units";

const RANGES = [
  { value: "91", label: "3 months" },
  { value: "182", label: "6 months" },
  { value: "365", label: "1 year" },
];

function weekLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Distance per week; the tooltip adds the number of runs and the longest. */
function WeeklyDistanceChart({ weeks, unit }: { weeks: RunningWeek[]; unit: DistanceUnit }) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(
    () => ({
      animationDuration: 300,
      grid: { left: 4, right: 4, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "category",
        data: weeks.map((w) => w.week_start),
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: { color: theme.textMuted, hideOverlap: true, formatter: weekLabel },
      },
      yAxis: {
        type: "value",
        splitNumber: 4,
        axisLabel: { color: theme.textMuted },
        splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow", shadowStyle: { color: theme.grid, opacity: 0.4 } },
        backgroundColor: theme.tooltip,
        borderColor: theme.tooltipBorder,
        padding: [6, 8],
        formatter: (params: unknown) => {
          const week = weeks[(params as { dataIndex: number }[])[0]?.dataIndex ?? 0];
          const longest = week.longest_m
            ? `<div style="color:${theme.textSecondary}">longest ${formatDistance(week.longest_m, unit, 1)}</div>`
            : "";
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">Week of ${weekLabel(week.week_start)}</div>` +
            `<b style="color:${theme.textPrimary}">${formatDistance(week.distance_m, unit, 1)}</b>` +
            ` <span style="color:${theme.textSecondary}">in ${week.runs} ${week.runs === 1 ? "run" : "runs"}</span>` +
            longest
          );
        },
      },
      series: [
        {
          name: "Distance",
          type: "bar",
          data: weeks.map((w) => Number(metresToUnit(w.distance_m, unit).toFixed(1))),
          itemStyle: { color: theme.accent, borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 22,
        },
      ],
    }),
    [weeks, unit, theme],
  );
  return <EChart option={option} height={180} label={`Running distance per week in ${unit}`} />;
}

/** Efficiency of each run as quiet dots, its trend as the accent line. */
function EfficiencyChart({ points }: { points: EfficiencyPoint[] }) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(
    () => ({
      animationDuration: 300,
      grid: { left: 4, right: 12, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "time",
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: { color: theme.textMuted, hideOverlap: true, formatter: formatShortDate },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 4,
        axisLabel: { color: theme.textMuted, formatter: (v: number) => v.toFixed(2) },
        splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: theme.axis, width: 1 } },
        backgroundColor: theme.tooltip,
        borderColor: theme.tooltipBorder,
        padding: [6, 8],
        formatter: (params: unknown) => {
          const [first] = params as { value: [number, number] }[];
          const point = points.find((p) => dayTime(p.date) === first?.value[0]);
          if (!point) return "";
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">${formatDayLabel(point.date)}</div>` +
            `<b style="color:${theme.textPrimary}">${point.efficiency.toFixed(2)}</b> <span style="color:${theme.textSecondary}">this run</span>` +
            `<div><b style="color:${theme.textPrimary}">${point.trend.toFixed(2)}</b> <span style="color:${theme.textSecondary}">trend</span></div>`
          );
        },
      },
      series: [
        {
          name: "Runs",
          type: "scatter",
          data: points.map((p) => [dayTime(p.date), p.efficiency]),
          symbolSize: 7,
          itemStyle: { color: theme.context, borderColor: theme.surface, borderWidth: 1 },
        },
        {
          name: "Trend",
          type: "line",
          data: points.map((p) => [dayTime(p.date), p.trend]),
          showSymbol: false,
          lineStyle: { width: 2, color: theme.accent, cap: "round", join: "round" },
          itemStyle: { color: theme.accent },
        },
      ],
    }),
    [points, theme],
  );
  return <EChart option={option} height={180} label="Aerobic efficiency of each run and its trend" />;
}

/** Running: race predictions, distance per week and aerobic efficiency. */
export function RunningPage() {
  const units = useUnits();
  const [days, setDays] = useState("182");
  const end = todayIso();
  const insights = useRunningInsights({ start: addDays(end, -Number(days)), end });

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>Running</Title>
        <SegmentedControl data={RANGES} value={days} onChange={setDays} size="xs" />
        {insights.isError && <Alert color="red">{insights.error.message}</Alert>}
        {!insights.data || !units.ready ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : (
          <Stack style={{ opacity: insights.isPlaceholderData ? 0.5 : 1 }}>
            <Card withBorder padding="sm">
              <Group justify="space-between" mb={4}>
                <Text fw={600}>Race predictions</Text>
                <Anchor component={Link} to="/records" size="sm">
                  Records
                </Anchor>
              </Group>
              {insights.data.predictions.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Predictions need a run of at least a mile in the last 12 weeks.
                </Text>
              ) : (
                <Stack gap="xs">
                  {insights.data.predictions.map((p) => (
                    <Group
                      key={p.distance_m}
                      justify="space-between"
                      wrap="nowrap"
                      align="flex-start"
                      role="row"
                      aria-label={p.label}
                    >
                      <div style={{ minWidth: 0 }}>
                        <Text size="sm">{p.label}</Text>
                        <Anchor component={Link} to={`/activities/${p.activity_id}`} size="xs" c="dimmed">
                          from {formatDistance(p.from_distance_m, units.distance, 1)} in{" "}
                          {formatDuration(p.from_seconds)}
                        </Anchor>
                      </div>
                      <div style={{ textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                        <Text size="sm" fw={600}>
                          {formatDuration(p.seconds)}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {formatPace((p.seconds / p.distance_m) * 1000, units.distance)}
                        </Text>
                      </div>
                    </Group>
                  ))}
                </Stack>
              )}
              <Text size="xs" c="dimmed" mt={4}>
                From your fastest efforts of the last 12 weeks (Riegel's formula), assuming you
                train for the distance.
              </Text>
            </Card>
            <Card withBorder padding="sm">
              <Text fw={600} mb={4}>
                Distance per week
              </Text>
              <WeeklyDistanceChart weeks={insights.data.weeks} unit={units.distance} />
            </Card>
            <Card withBorder padding="sm">
              <Text fw={600}>Aerobic efficiency</Text>
              <Text size="xs" c="dimmed" mb={4}>
                Metres a minute for each heartbeat a minute, from runs of 20 minutes or more with
                heart rate: rising means more speed for the same effort.
              </Text>
              {insights.data.efficiency.length > 1 ? (
                <EfficiencyChart points={insights.data.efficiency} />
              ) : (
                <Text size="sm" c="dimmed">
                  Not enough runs with heart rate in this period.
                </Text>
              )}
            </Card>
          </Stack>
        )}
      </Stack>
    </Container>
  );
}
