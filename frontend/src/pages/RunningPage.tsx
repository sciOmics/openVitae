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
import type { EfficiencyPoint, GarminInsights, RunningWeek, WeekZones } from "../api/client";
import { useGarminInsights, useRunningInsights } from "../api/insights";
import { EChart, type ChartOption } from "../components/charts/EChart";
import { useChartTheme } from "../hooks/useChartTheme";
import { useUnits } from "../hooks/useUnits";
import { addDays, formatDayLabel, formatShortDate, todayIso } from "../lib/dates";
import { dayTime } from "../lib/insights";
import { zoneSplit } from "../lib/running";
import {
  formatDistance,
  formatDuration,
  formatHoursMinutes,
  formatPace,
  metresToUnit,
  type DistanceUnit,
} from "../lib/units";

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

const ZONE_GROUPS = [
  { key: "easy_s", label: "Easy" },
  { key: "moderate_s", label: "Moderate" },
  { key: "hard_s", label: "Hard" },
] as const;

/** Hours of running per week in easy, moderate and hard zones, stacked light to dark. */
function ZonesChart({ weeks }: { weeks: WeekZones[] }) {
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
        axisLabel: { color: theme.textMuted, formatter: (v: number) => `${v} h` },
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
          const rows = ZONE_GROUPS.map(
            (group, i) =>
              `<div style="display:flex;align-items:center;gap:6px;margin-top:2px">` +
              `<span style="width:8px;height:8px;border-radius:2px;background:${theme.ordinal[i]}"></span>` +
              `<b style="color:${theme.textPrimary}">${formatHoursMinutes(week[group.key])}</b>` +
              `<span style="color:${theme.textSecondary}">${group.label.toLowerCase()}</span></div>`,
          );
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">Week of ${weekLabel(week.week_start)}</div>` +
            rows.join("")
          );
        },
      },
      series: ZONE_GROUPS.map((group, i) => ({
        name: group.label,
        type: "bar",
        stack: "zones",
        // Empty parts aren't drawn; the top part of each week gets the rounded end.
        data: weeks.map((w) => {
          if (w[group.key] <= 0) return null;
          const top = !ZONE_GROUPS.slice(i + 1).some((g) => w[g.key] > 0);
          return {
            value: Number((w[group.key] / 3600).toFixed(2)),
            itemStyle: { borderRadius: top ? [4, 4, 0, 0] : 0 },
          };
        }),
        // A surface-coloured edge leaves a 2px gap between the stacked parts.
        itemStyle: { color: theme.ordinal[i], borderColor: theme.surface, borderWidth: 2 },
        barMaxWidth: 22,
      })),
    }),
    [weeks, theme],
  );
  return (
    <>
      <Group gap="md" mb={4}>
        {ZONE_GROUPS.map((group, i) => (
          <Group key={group.key} gap={6}>
            <div style={{ width: 10, height: 10, borderRadius: 2, background: theme.ordinal[i] }} />
            <Text size="xs" c="dimmed">
              {group.label}
            </Text>
          </Group>
        ))}
      </Group>
      <EChart option={option} height={180} label="Hours of running per week in easy, moderate and hard heart-rate zones" />
    </>
  );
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

function ZonesSummary({
  weeks,
  maxHr,
}: {
  weeks: WeekZones[];
  maxHr: { bpm: number; estimated: boolean };
}) {
  const lastFour = zoneSplit(weeks.slice(-4));
  if (!weeks.some((w) => w.easy_s + w.moderate_s + w.hard_s > 0)) {
    return (
      <Text size="sm" c="dimmed">
        No runs with heart-rate samples in this period.
      </Text>
    );
  }
  return (
    <>
      {lastFour && (
        <Text size="sm" mb="xs">
          Last four weeks: {lastFour.easy}% easy, {lastFour.moderate}% moderate, {lastFour.hard}%
          hard{" "}
          <Text span size="xs" c="dimmed">
            (many plans aim for about 80% easy)
          </Text>
        </Text>
      )}
      <ZonesChart weeks={weeks} />
      <Text size="xs" c="dimmed" mt={4}>
        Easy is zones 1–2 (50–70% of your maximum heart rate, {maxHr.bpm} bpm
        {maxHr.estimated ? ", estimated from your age" : ""}), moderate zone 3 (70–80%) and hard
        zones 4–5 (80% and above). From runs with heart-rate samples.
      </Text>
    </>
  );
}

/** Running: race predictions, distance and heart-rate zones per week, aerobic efficiency. */
/** Garmin Connect's own race predictions, beside openVitae's, when Garmin is linked. */
function GarminPredictions({ insights }: { insights: GarminInsights }) {
  return (
    <Stack gap={4} mt="sm" role="group" aria-label="Garmin's predictions">
      <Text size="sm" fw={600}>
        Garmin's predictions
      </Text>
      {insights.predictions.map((p) => (
        <Group key={p.distance_m} justify="space-between" wrap="nowrap" role="row" aria-label={`Garmin ${p.name}`}>
          <Text size="sm">{p.name}</Text>
          <Text size="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
            {formatDuration(p.seconds)}
          </Text>
        </Group>
      ))}
      {insights.predictions_on && (
        <Text size="xs" c="dimmed">
          From Garmin Connect, {formatDayLabel(insights.predictions_on)}.
        </Text>
      )}
    </Stack>
  );
}

export function RunningPage() {
  const units = useUnits();
  const [days, setDays] = useState("182");
  const end = todayIso();
  const insights = useRunningInsights({ start: addDays(end, -Number(days)), end });
  const garmin = useGarminInsights();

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
              {garmin.data && garmin.data.predictions.length > 0 && (
                <GarminPredictions insights={garmin.data} />
              )}
            </Card>
            <Card withBorder padding="sm">
              <Text fw={600} mb={4}>
                Distance per week
              </Text>
              <WeeklyDistanceChart weeks={insights.data.weeks} unit={units.distance} />
            </Card>
            <Card withBorder padding="sm">
              <Text fw={600}>Time in heart-rate zones</Text>
              {!insights.data.max_hr ? (
                <Text size="sm" c="dimmed">
                  Add your maximum heart rate (or birth date) in{" "}
                  <Anchor component={Link} to="/settings/profile" inherit>
                    Settings
                  </Anchor>{" "}
                  to see this.
                </Text>
              ) : (
                <ZonesSummary weeks={insights.data.zones} maxHr={insights.data.max_hr} />
              )}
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
