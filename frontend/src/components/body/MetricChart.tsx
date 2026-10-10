import { Box, Group, Text } from "@mantine/core";
import { useMemo } from "react";
import type { SeriesPoint } from "../../api/client";
import { useChartTheme, type ChartTheme } from "../../hooks/useChartTheme";
import { formatDayLabel, formatShortDate } from "../../lib/dates";
import { formatDisplayValue, type MetricDisplay } from "../../lib/metrics";
import { EChart, type ChartOption } from "../charts/EChart";

/** A reading's position on the time axis: its local time, or noon when only the date is known. */
function pointTime(point: SeriesPoint): number {
  return new Date(`${point.date}T${point.time ?? "12:00:00"}`).getTime();
}

type AxisParam = { seriesName: string; value: [number, number] };

function tooltipHtml(
  params: AxisParam[],
  display: MetricDisplay,
  theme: ChartTheme,
  dateAt: Map<number, string>,
): string {
  // Values lead, labels follow; each row is keyed by a small copy of its mark.
  const reading = params.find((p) => p.seriesName === "Readings");
  const trend = params.find((p) => p.seriesName === "Trend");
  const date = dateAt.get((reading ?? trend)!.value[0]) ?? "";
  const row = (key: string, value: number, label: string) =>
    `<div style="display:flex;align-items:center;gap:6px;margin-top:2px">${key}` +
    `<b style="color:${theme.textPrimary}">${formatDisplayValue(value, display)}</b>` +
    `<span style="color:${theme.textSecondary}">${label}</span></div>`;
  const dot = `<span style="width:8px;height:8px;border-radius:50%;background:${theme.context}"></span>`;
  const line = `<span style="width:12px;height:2px;background:${theme.accent}"></span>`;
  return (
    `<div style="color:${theme.textSecondary};font-size:12px">${formatDayLabel(date)}</div>` +
    (reading ? row(dot, reading.value[1], "reading") : "") +
    (trend ? row(line, trend.value[1], "trend") : "")
  );
}

/** Readings as quiet dots with the smoothed trend as the one accent line. */
export function MetricChart({
  points,
  display,
  name,
  goal,
}: {
  points: SeriesPoint[];
  display: MetricDisplay;
  name: string;
  /** A target to draw as a dashed line, in the metric's stored unit. */
  goal?: number;
}) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(() => {
    const round = (value: number) => Number(display.toDisplay(value).toFixed(display.decimals));
    const dateAt = new Map(points.map((p) => [pointTime(p), p.date]));
    return {
      animationDuration: 300,
      grid: { left: 4, right: 52, top: 12, bottom: 4 },
      xAxis: {
        type: "time",
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: { color: theme.textMuted, hideOverlap: true, formatter: formatShortDate },
        splitLine: { show: false },
      },
      yAxis: {
        type: "value",
        scale: true, // trends need room to show change; they don't need to start at zero
        // Stretch to the goal, so its line is on the chart even before the trend nears it.
        ...(goal === undefined
          ? {}
          : {
              min: (extent: { min: number }) => Math.min(extent.min, round(goal)),
              max: (extent: { max: number }) => Math.max(extent.max, round(goal)),
            }),
        splitNumber: 4,
        axisLabel: { color: theme.textMuted },
        splitLine: { lineStyle: { color: theme.grid, width: 1, type: "solid" } },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: theme.axis, width: 1 } },
        backgroundColor: theme.tooltip,
        borderColor: theme.tooltipBorder,
        padding: [8, 10],
        formatter: (params: unknown) => tooltipHtml(params as AxisParam[], display, theme, dateAt),
      },
      series: [
        {
          name: "Readings",
          type: "scatter",
          data: points.map((p) => [pointTime(p), round(p.value)]),
          symbolSize: 8,
          itemStyle: { color: theme.context, borderColor: theme.surface, borderWidth: 2 },
          z: 2,
        },
        {
          name: "Trend",
          type: "line",
          data: points.map((p) => [pointTime(p), round(p.trend)]),
          showSymbol: false,
          lineStyle: { width: 2, color: theme.accent, cap: "round", join: "round" },
          itemStyle: { color: theme.accent },
          endLabel: {
            show: true,
            color: theme.textSecondary,
            fontWeight: 600,
            formatter: (p: { value: [number, number] }) => p.value[1].toFixed(display.decimals),
          },
          // The goal: a recessive dashed rule, labelled in text ink rather than a series colour.
          markLine:
            goal === undefined
              ? undefined
              : {
                  silent: true,
                  symbol: "none",
                  lineStyle: { color: theme.textMuted, type: "dashed", width: 1 },
                  label: {
                    position: "insideStartTop",
                    color: theme.textSecondary,
                    formatter: `Goal ${formatDisplayValue(round(goal), display)}`,
                  },
                  data: [{ yAxis: round(goal) }],
                },
          z: 3,
        },
      ],
    };
  }, [points, display, theme, goal]);

  return (
    <Box>
      <Group gap="md" mb={4}>
        <Group gap={6}>
          <Box w={8} h={8} style={{ borderRadius: "50%", background: theme.context }} />
          <Text size="xs" c="dimmed">
            Readings
          </Text>
        </Group>
        <Group gap={6}>
          <Box w={12} h={2} style={{ background: theme.accent }} />
          <Text size="xs" c="dimmed">
            Trend (smoothed)
          </Text>
        </Group>
      </Group>
      <EChart option={option} height={240} label={`${name} readings and trend over time`} />
    </Box>
  );
}
