import {
  Alert,
  Card,
  Center,
  Container,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useMemo, useState } from "react";
import type { EnergyDay } from "../api/client";
import { useEnergyBalance } from "../api/food";
import { BackLink } from "../components/BackLink";
import { EChart, type ChartOption } from "../components/charts/EChart";
import { useChartTheme } from "../hooks/useChartTheme";
import { useUnits } from "../hooks/useUnits";
import { addDays, formatDayLabel, formatShortDate, todayIso } from "../lib/dates";
import { weeklyEnergy, type EnergyWeek } from "../lib/energy";
import { amount } from "../lib/food";
import { dayTime } from "../lib/insights";
import { formatMass, kgToUnit, type MassUnit } from "../lib/units";

const RANGES = [
  { value: "4", label: "4 weeks" },
  { value: "8", label: "8 weeks" },
  { value: "13", label: "3 months" },
  { value: "26", label: "6 months" },
];

const SERIES = [
  { key: "intake", label: "Eaten" },
  { key: "burned", label: "Burned (watch)" },
] as const;

function weekLabel(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Eaten and burned, a day on average each week: two lines on one kcal axis. */
function WeeklyChart({ weeks }: { weeks: EnergyWeek[] }) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(
    () => ({
      animationDuration: 300,
      grid: { left: 4, right: 12, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "category",
        data: weeks.map((w) => w.week),
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: { color: theme.textMuted, hideOverlap: true, formatter: weekLabel },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 4,
        axisLabel: { color: theme.textMuted, formatter: (v: number) => v.toLocaleString() },
        splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: theme.axis, width: 1 } },
        backgroundColor: theme.tooltip,
        borderColor: theme.tooltipBorder,
        padding: [6, 8],
        formatter: (params: unknown) => {
          const week = weeks[(params as { dataIndex: number }[])[0]?.dataIndex ?? 0];
          const rows = SERIES.map((series, i) => {
            const value = week[series.key];
            return (
              `<div style="display:flex;align-items:center;gap:6px;margin-top:2px">` +
              `<span style="width:8px;height:8px;border-radius:2px;background:${theme.categorical[i]}"></span>` +
              `<b style="color:${theme.textPrimary}">${value == null ? "–" : `${amount(value, "kcal")} kcal`}</b>` +
              `<span style="color:${theme.textSecondary}">${series.label.toLowerCase()}</span></div>`
            );
          });
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">Week of ${weekLabel(week.week)} · ${week.logged} of 7 days logged</div>` +
            rows.join("")
          );
        },
      },
      series: SERIES.map((series, i) => ({
        name: series.label,
        type: "line",
        data: weeks.map((w) => (w[series.key] == null ? null : Math.round(w[series.key]!))),
        connectNulls: true,
        symbolSize: 6,
        lineStyle: { width: 2, color: theme.categorical[i], cap: "round", join: "round" },
        itemStyle: { color: theme.categorical[i], borderColor: theme.surface, borderWidth: 1 },
      })),
    }),
    [weeks, theme],
  );
  return (
    <>
      <Group gap="md" mb={4}>
        {SERIES.map((series, i) => (
          <Group key={series.key} gap={6} wrap="nowrap">
            <div style={{ width: 10, height: 10, borderRadius: 2, background: theme.categorical[i] }} />
            <Text size="xs" c="dimmed">
              {series.label}
            </Text>
          </Group>
        ))}
      </Group>
      <EChart option={option} height={200} label="Calories eaten and burned, a day on average each week" />
    </>
  );
}

/** The smoothed body weight, a point on each day with a weigh-in. */
function WeightChart({ days, unit }: { days: EnergyDay[]; unit: MassUnit }) {
  const theme = useChartTheme();
  const points = days.filter((d) => d.weight_trend != null);
  const option = useMemo<ChartOption>(
    () => ({
      animationDuration: 300,
      grid: { left: 4, right: 12, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "time",
        min: dayTime(days[0].date),
        max: dayTime(days[days.length - 1].date),
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: { color: theme.textMuted, hideOverlap: true, formatter: formatShortDate },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 4,
        axisLabel: { color: theme.textMuted, formatter: (v: number) => `${v} ${unit}` },
        splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: theme.axis, width: 1 } },
        backgroundColor: theme.tooltip,
        borderColor: theme.tooltipBorder,
        padding: [6, 8],
        formatter: (params: unknown) => {
          const [first] = params as { dataIndex: number }[];
          const point = points[first?.dataIndex ?? 0];
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">${formatDayLabel(point.date)}</div>` +
            `<b style="color:${theme.textPrimary}">${formatMass(point.weight_trend!, unit)}</b> <span style="color:${theme.textSecondary}">trend</span>`
          );
        },
      },
      series: [
        {
          name: "Weight trend",
          type: "line",
          data: points.map((p) => [dayTime(p.date), Number(kgToUnit(p.weight_trend!, unit).toFixed(1))]),
          showSymbol: points.length <= 30,
          symbolSize: 6,
          lineStyle: { width: 2, color: theme.accent, cap: "round", join: "round" },
          itemStyle: { color: theme.accent, borderColor: theme.surface, borderWidth: 1 },
        },
      ],
    }),
    [days, points, theme, unit],
  );
  return <EChart option={option} height={180} label={`Body weight trend in ${unit}`} />;
}

/** What's eaten against what's burned, and what that says about the weight. */
export function EnergyPage() {
  const units = useUnits();
  const [range, setRange] = useState("8");
  const end = addDays(todayIso(), -1);
  const start = addDays(end, -(Number(range) * 7 - 1));
  const balance = useEnergyBalance(start, end);
  const data = balance.data;
  const weeks = useMemo(() => (data ? weeklyEnergy(data.days, units.weekStart) : []), [data, units.weekStart]);
  const estimate = data?.estimate;
  const change = (kg: number) => {
    const text = formatMass(Math.abs(kg), units.mass, 1);
    return kg < 0 ? `down ${text}` : kg > 0 ? `up ${text}` : "steady";
  };

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/food" label="Food" />
        <Title order={2}>Energy balance</Title>
        <SegmentedControl data={RANGES} value={range} onChange={setRange} size="xs" />
        {balance.isError && <Alert color="red">{balance.error.message}</Alert>}
        {!data || !units.ready ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : (
          <>
            <Card withBorder padding="sm">
              {estimate ? (
                <Stack gap={4}>
                  <Text size="sm" c="dimmed">
                    What you burn, from what you ate and your weight
                  </Text>
                  <Text fw={600} size="xl" style={{ fontVariantNumeric: "tabular-nums" }}>
                    About {amount(estimate.burned, "kcal")} kcal a day
                  </Text>
                  <Text size="sm">
                    You ate {amount(estimate.intake, "kcal")} kcal a day on the {estimate.logged_days} days
                    you logged in the last four weeks, and your weight trend went{" "}
                    {change(estimate.weight_change_kg)}.
                    {estimate.watch != null && ` Your watch estimates ${amount(estimate.watch, "kcal")} kcal.`}
                  </Text>
                </Stack>
              ) : (
                <Text size="sm" c="dimmed">
                  An estimate of what you burn needs a few more weeks of data. {data.missing}
                </Text>
              )}
            </Card>
            <Card withBorder padding="sm">
              <Text fw={600} mb={4}>
                Eaten and burned, a day on average
              </Text>
              {weeks.some((w) => w.intake != null || w.burned != null) ? (
                <>
                  <WeeklyChart weeks={weeks} />
                  <Table mt="xs" verticalSpacing={4} fz="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>Week of</Table.Th>
                        <Table.Th ta="right">Eaten</Table.Th>
                        <Table.Th ta="right">Burned</Table.Th>
                        <Table.Th ta="right">Weight</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {[...weeks].reverse().map((week) => (
                        <Table.Tr key={week.week}>
                          <Table.Td>{weekLabel(week.week)}</Table.Td>
                          <Table.Td ta="right">{week.intake == null ? "–" : amount(week.intake, "kcal")}</Table.Td>
                          <Table.Td ta="right">{week.burned == null ? "–" : amount(week.burned, "kcal")}</Table.Td>
                          <Table.Td ta="right">
                            {week.weightChange == null
                              ? "–"
                              : `${week.weightChange > 0 ? "+" : week.weightChange < 0 ? "−" : ""}${formatMass(Math.abs(week.weightChange), units.mass, 1)}`}
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </>
              ) : (
                <Text size="sm" c="dimmed">
                  Nothing eaten or burned recorded in this period.
                </Text>
              )}
            </Card>
            {data.days.some((d) => d.weight_trend != null) && (
              <Card withBorder padding="sm">
                <Text fw={600} mb={4}>
                  Weight trend
                </Text>
                <WeightChart days={data.days} unit={units.mass} />
              </Card>
            )}
          </>
        )}
        <Text size="xs" c="dimmed">
          A kilogram of body weight is roughly 7,700 kcal, so the estimate is what you'd have to
          burn for what you ate to explain how your weight moved. Days without food logged are
          left out, so log whole days. Burned comes from your watch, when it's connected.
        </Text>
      </Stack>
    </Container>
  );
}
