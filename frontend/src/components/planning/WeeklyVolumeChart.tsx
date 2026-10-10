import { Box, Group, Text } from "@mantine/core";
import { useMemo } from "react";
import { useChartTheme, type ChartTheme } from "../../hooks/useChartTheme";
import { todayIso, weekStartOf, type WeekStart } from "../../lib/dates";
import type { WeekTotals } from "../../lib/planning";
import { formatDistance, metresToUnit, type DistanceUnit } from "../../lib/units";
import { EChart, type ChartOption } from "../charts/EChart";

/** "Oct 5": the first day of a week, short. */
function weekLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function tooltipHtml(week: WeekTotals, unit: DistanceUnit, theme: ChartTheme, future: boolean): string {
  const row = (swatch: string, value: string, label: string) =>
    `<div style="display:flex;align-items:center;gap:6px;margin-top:2px">${swatch}` +
    `<b style="color:${theme.textPrimary}">${value}</b>` +
    `<span style="color:${theme.textSecondary}">${label}</span></div>`;
  const square = (color: string) =>
    `<span style="width:8px;height:8px;border-radius:2px;background:${color}"></span>`;
  return (
    `<div style="color:${theme.textSecondary};font-size:12px">Week of ${weekLabel(week.start)}</div>` +
    row(square(theme.context), formatDistance(week.plannedM, unit, 1), "planned") +
    (future ? "" : row(square(theme.accent), formatDistance(week.actualM, unit, 1), "done")) +
    (week.total > 0
      ? `<div style="color:${theme.textSecondary};margin-top:4px">${week.done} of ${week.total} workouts done</div>`
      : "")
  );
}

/**
 * Running distance per week: what was planned (quiet gray) against what was done (the accent).
 * Weeks that haven't happened yet show only their plan.
 */
export function WeeklyVolumeChart({
  weeks,
  unit,
  weekStart,
}: {
  weeks: WeekTotals[];
  unit: DistanceUnit;
  weekStart: WeekStart;
}) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(() => {
    const thisWeek = weekStartOf(todayIso(), weekStart);
    const isFuture = (week: WeekTotals) => week.start > thisWeek;
    const toUnit = (metres: number) => Number(metresToUnit(metres, unit).toFixed(1));
    const bar = (color: string) => ({
      color,
      borderRadius: [4, 4, 0, 0],
    });
    return {
      animationDuration: 300,
      grid: { left: 4, right: 4, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "category",
        data: weeks.map((w) => w.start),
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: {
          color: theme.textMuted,
          hideOverlap: true,
          formatter: (iso: string) => (iso === thisWeek ? "This week" : weekLabel(iso)),
        },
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
        padding: [8, 10],
        formatter: (params: unknown) => {
          const index = (params as { dataIndex: number }[])[0]?.dataIndex ?? 0;
          return tooltipHtml(weeks[index], unit, theme, isFuture(weeks[index]));
        },
      },
      series: [
        {
          name: "Planned",
          type: "bar",
          data: weeks.map((w) => toUnit(w.plannedM)),
          itemStyle: bar(theme.context),
          barGap: "12%",
          barMaxWidth: 22,
        },
        {
          name: "Done",
          type: "bar",
          data: weeks.map((w) => (isFuture(w) ? null : toUnit(w.actualM))),
          itemStyle: bar(theme.accent),
          barMaxWidth: 22,
        },
      ],
    };
  }, [weeks, unit, weekStart, theme]);

  return (
    <Box>
      <Group gap="md" mb={4}>
        {[
          { color: theme.context, label: "Planned" },
          { color: theme.accent, label: "Done" },
        ].map((item) => (
          <Group key={item.label} gap={6}>
            <Box w={10} h={10} style={{ borderRadius: 2, background: item.color }} />
            <Text size="xs" c="dimmed">
              {item.label}
            </Text>
          </Group>
        ))}
        <Text size="xs" c="dimmed" ml="auto">
          {unit}
        </Text>
      </Group>
      <EChart option={option} height={200} label={`Running distance per week in ${unit}, planned and done`} />
    </Box>
  );
}
