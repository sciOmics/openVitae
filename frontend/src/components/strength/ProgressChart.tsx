import { Box, Group, Text } from "@mantine/core";
import { useMemo } from "react";
import type { SessionSummary } from "../../api/client";
import { useChartTheme, type ChartTheme } from "../../hooks/useChartTheme";
import { formatDayLabel, formatShortDate } from "../../lib/dates";
import type { ProgressMetric } from "../../lib/progress";
import { formatDuration, kgToUnit, type MassUnit } from "../../lib/units";
import { EChart, type ChartOption } from "../charts/EChart";

/** A session's place on the time axis: noon on its date. */
const timeOf = (session: SessionSummary) => new Date(`${session.date}T12:00:00`).getTime();

type Series = { name: string; values: (number | null)[] };

function seriesFor(sessions: SessionSummary[], metric: ProgressMetric, unit: MassUnit): Series[] {
  const weight = (kg: number | null) => (kg === null ? null : Number(kgToUnit(kg, unit).toFixed(1)));
  switch (metric) {
    case "weight":
      return [
        { name: "Estimated 1RM", values: sessions.map((s) => weight(s.e1rm_kg)) },
        { name: "Top set", values: sessions.map((s) => weight(s.top_load_kg)) },
      ];
    case "time":
      return [{ name: "Longest hold", values: sessions.map((s) => s.max_duration_s) }];
    case "distance":
      return [{ name: "Longest", values: sessions.map((s) => s.max_distance_m) }];
    default:
      return [{ name: "Most reps", values: sessions.map((s) => s.max_reps) }];
  }
}

function formatValue(value: number, metric: ProgressMetric, unit: MassUnit): string {
  if (metric === "weight") return `${value} ${unit}`;
  if (metric === "time") return formatDuration(value);
  if (metric === "distance") return `${value} m`;
  return `${value} reps`;
}

function tooltipHtml(
  session: SessionSummary,
  series: Series[],
  index: number,
  metric: ProgressMetric,
  unit: MassUnit,
  theme: ChartTheme,
): string {
  const swatches = [
    `<span style="width:12px;height:2px;background:${theme.accent}"></span>`,
    `<span style="width:8px;height:8px;border-radius:50%;background:${theme.context}"></span>`,
  ];
  const rows = series
    .map((s, i) => {
      const value = s.values[index];
      if (value === null) return "";
      const extra = s.name === "Top set" && session.top_reps ? ` × ${session.top_reps}` : "";
      return (
        `<div style="display:flex;align-items:center;gap:6px;margin-top:2px">${swatches[i]}` +
        `<b style="color:${theme.textPrimary}">${formatValue(value, metric, unit)}${extra}</b>` +
        `<span style="color:${theme.textSecondary}">${s.name.toLowerCase()}</span></div>`
      );
    })
    .join("");
  return `<div style="color:${theme.textSecondary};font-size:12px">${formatDayLabel(session.date)}</div>${rows}`;
}

/**
 * An exercise over time. Loaded lifts show the estimated one-rep max as the line and each
 * session's heaviest set as quiet dots; other exercises show their best set per session.
 */
export function ProgressChart({
  sessions,
  metric,
  unit,
  name,
}: {
  sessions: SessionSummary[];
  metric: ProgressMetric;
  unit: MassUnit;
  name: string;
}) {
  const theme = useChartTheme();
  const series = useMemo(() => seriesFor(sessions, metric, unit), [sessions, metric, unit]);
  const option = useMemo<ChartOption>(() => {
    const times = sessions.map(timeOf);
    const byTime = new Map(times.map((t, i) => [t, i]));
    const [main, context] = series;
    return {
      animationDuration: 300,
      grid: { left: 4, right: 16, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "time",
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: {
          color: theme.textMuted,
          hideOverlap: true,
          formatter: formatShortDate,
        },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: true, // progress needs room to show change; it doesn't need to start at zero
        splitNumber: 4,
        axisLabel: {
          color: theme.textMuted,
          formatter: (value: number) => (metric === "time" ? formatDuration(value) : String(value)),
        },
        splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: theme.axis, width: 1 } },
        backgroundColor: theme.tooltip,
        borderColor: theme.tooltipBorder,
        padding: [8, 10],
        formatter: (params: unknown) => {
          const first = (params as { value: [number, number] }[])[0];
          const index = byTime.get(first.value[0]) ?? 0;
          return tooltipHtml(sessions[index], series, index, metric, unit, theme);
        },
      },
      series: [
        ...(context
          ? [
              {
                name: context.name,
                type: "scatter",
                data: times.map((t, i) => [t, context.values[i]]),
                symbolSize: 8,
                itemStyle: { color: theme.context, borderColor: theme.surface, borderWidth: 2 },
                z: 2,
              },
            ]
          : []),
        {
          name: main.name,
          type: "line",
          data: times.map((t, i) => [t, main.values[i]]),
          connectNulls: true,
          symbol: "circle",
          symbolSize: 8,
          showSymbol: sessions.length <= 30,
          lineStyle: { width: 2, color: theme.accent, cap: "round", join: "round" },
          itemStyle: { color: theme.accent, borderColor: theme.surface, borderWidth: 2 },
          z: 3,
        },
      ],
    };
  }, [sessions, series, metric, unit, theme]);

  return (
    <Box>
      {series.length > 1 && (
        <Group gap="md" mb={4}>
          <Group gap={6}>
            <Box w={12} h={2} style={{ background: theme.accent }} />
            <Text size="xs" c="dimmed">
              {series[0].name}
            </Text>
          </Group>
          <Group gap={6}>
            <Box w={8} h={8} style={{ borderRadius: "50%", background: theme.context }} />
            <Text size="xs" c="dimmed">
              {series[1].name}
            </Text>
          </Group>
        </Group>
      )}
      <EChart option={option} height={220} label={`${name}: ${series[0].name.toLowerCase()} per workout`} />
    </Box>
  );
}
