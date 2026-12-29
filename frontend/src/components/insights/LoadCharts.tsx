import { Box, Group, Text } from "@mantine/core";
import { useMemo } from "react";
import type { LoadDay, LoadWeek } from "../../api/client";
import { useChartTheme, type ChartTheme } from "../../hooks/useChartTheme";
import { CATEGORY_LABELS, type Category } from "../../lib/activityTypes";
import { formatShortDate } from "../../lib/dates";
import { dayTime, USUAL_RATIO } from "../../lib/insights";
import { EChart, type ChartOption } from "../charts/EChart";

function weekLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function weekTooltip(week: LoadWeek, theme: ChartTheme): string {
  const line = (value: string, label: string) =>
    `<div style="margin-top:2px"><b style="color:${theme.textPrimary}">${value}</b> ` +
    `<span style="color:${theme.textSecondary}">${label}</span></div>`;
  const parts = Object.entries(week.by_category)
    .sort((a, b) => b[1] - a[1])
    .map(([category, load]) => line(Math.round(load).toLocaleString(), CATEGORY_LABELS[category as Category] ?? category));
  const sessions = `${week.sessions} ${week.sessions === 1 ? "session" : "sessions"}`;
  const note = (text: string) => `<div style="color:${theme.textSecondary};margin-top:4px">${text}</div>`;
  const unrated =
    (week.estimated ? note(`${week.estimated} without an effort, estimated from heart rate`) : "") +
    (week.unrated ? note(`${week.unrated} without an effort or heart rate, not counted`) : "");
  return (
    `<div style="color:${theme.textSecondary};font-size:12px">Week of ${weekLabel(week.week_start)} · ${sessions}</div>` +
    line(Math.round(week.load).toLocaleString(), "load") +
    parts.join("") +
    unrated
  );
}

/** Load per week: one bar each, with the kinds of training it came from in the tooltip. */
export function WeeklyLoadChart({ weeks }: { weeks: LoadWeek[] }) {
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
        padding: [8, 10],
        formatter: (params: unknown) => {
          const index = (params as { dataIndex: number }[])[0]?.dataIndex ?? 0;
          return weekTooltip(weeks[index], theme);
        },
      },
      series: [
        {
          name: "Load",
          type: "bar",
          data: weeks.map((w) => Math.round(w.load)),
          itemStyle: { color: theme.accent, borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 22,
        },
      ],
    }),
    [weeks, theme],
  );
  return <EChart option={option} height={200} label="Training load per week" />;
}

/**
 * The load ratio day by day: the last week's load against the last four weeks'. The usual
 * range is shaded; above the dashed line is a sharp rise.
 */
export function LoadRatioChart({ days }: { days: LoadDay[] }) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(() => {
    const points = days.filter((d) => d.ratio != null).map((d) => [dayTime(d.date), d.ratio]);
    const highest = Math.max(2, ...points.map((p) => p[1] as number));
    return {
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
        min: 0,
        max: Math.ceil(highest * 2) / 2,
        splitNumber: 4,
        axisLabel: { color: theme.textMuted },
        splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: theme.axis, width: 1 } },
        backgroundColor: theme.tooltip,
        borderColor: theme.tooltipBorder,
        padding: [6, 8],
        formatter: (params: unknown) => {
          const [point] = params as { value: [number, number] }[];
          if (!point) return "";
          const day = days.find((d) => dayTime(d.date) === point.value[0]);
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">${formatShortDate(point.value[0])}</div>` +
            `<b style="color:${theme.textPrimary}">${point.value[1].toFixed(2)}</b>` +
            ` <span style="color:${theme.textSecondary}">load ratio</span>` +
            (day
              ? `<div style="color:${theme.textSecondary};margin-top:2px">last week ${Math.round(day.acute)} a day · last 4 weeks ${Math.round(day.chronic)}</div>`
              : "")
          );
        },
      },
      series: [
        {
          name: "Load ratio",
          type: "line",
          data: points,
          showSymbol: false,
          lineStyle: { width: 2, color: theme.accent, cap: "round", join: "round" },
          itemStyle: { color: theme.accent },
          markArea: {
            silent: true,
            itemStyle: { color: theme.context, opacity: 0.15 },
            data: [[{ yAxis: USUAL_RATIO.low }, { yAxis: USUAL_RATIO.high }]],
          },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: theme.textMuted, type: "dashed", width: 1 },
            label: { position: "insideEndTop", color: theme.textSecondary, formatter: "sharp rise" },
            data: [{ yAxis: USUAL_RATIO.sharp }],
          },
        },
      ],
    };
  }, [days, theme]);
  if (!days.some((d) => d.ratio != null)) {
    return (
      <Text size="sm" c="dimmed">
        The ratio needs four weeks of training with an effort to compare with.
      </Text>
    );
  }
  return (
    <Box>
      <Group gap="md" mb={4}>
        <Group gap={6}>
          <Box w={12} h={2} style={{ background: theme.accent }} />
          <Text size="xs" c="dimmed">
            Last week against the last four
          </Text>
        </Group>
        <Group gap={6}>
          <Box w={12} h={8} style={{ background: theme.context, opacity: 0.35 }} />
          <Text size="xs" c="dimmed">
            Usual range
          </Text>
        </Group>
      </Group>
      <EChart option={option} height={180} label="Load ratio over time, with the usual range shaded" />
    </Box>
  );
}
