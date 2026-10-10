import { Box, Group, Text } from "@mantine/core";
import { useMemo } from "react";
import type { RecoveryMetric } from "../../api/client";
import { useChartTheme } from "../../hooks/useChartTheme";
import { formatDayLabel, formatShortDate } from "../../lib/dates";
import { dayTime } from "../../lib/insights";
import { EChart, type ChartOption } from "../charts/EChart";

/**
 * Daily readings as quiet dots, their 7-day average as the accent line, and the normal range
 * (from the 60 days before each day) as a shaded band behind them.
 */
export function RecoveryChart({ metric }: { metric: RecoveryMetric }) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(() => {
    const unit = metric.unit ? ` ${metric.unit}` : "";
    const banded = metric.points.filter((p) => p.normal_low != null && p.normal_high != null);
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
        scale: true,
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
          const [first] = params as { value: [number, number] }[];
          if (!first) return "";
          const point = metric.points.find((p) => dayTime(p.date) === first.value[0]);
          if (!point) return "";
          const range =
            point.normal_low != null && point.normal_high != null
              ? `<div style="color:${theme.textSecondary};margin-top:2px">normal ${Math.round(point.normal_low)}–${Math.round(point.normal_high)}${unit}</div>`
              : "";
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">${formatDayLabel(point.date)}</div>` +
            `<b style="color:${theme.textPrimary}">${Math.round(point.value)}${unit}</b>` +
            ` <span style="color:${theme.textSecondary}">reading</span>` +
            `<div><b style="color:${theme.textPrimary}">${Math.round(point.average_7d)}${unit}</b>` +
            ` <span style="color:${theme.textSecondary}">7-day average</span></div>` +
            range
          );
        },
      },
      series: [
        // The band: its bottom edge (invisible), then its height stacked on top of it.
        {
          name: "band-low",
          type: "line",
          stack: "band",
          data: banded.map((p) => [dayTime(p.date), p.normal_low]),
          showSymbol: false,
          lineStyle: { opacity: 0 },
          silent: true,
          tooltip: { show: false },
        },
        {
          name: "Normal range",
          type: "line",
          stack: "band",
          data: banded.map((p) => [dayTime(p.date), (p.normal_high ?? 0) - (p.normal_low ?? 0)]),
          showSymbol: false,
          lineStyle: { opacity: 0 },
          areaStyle: { color: theme.context, opacity: 0.18 },
          silent: true,
        },
        {
          name: "Readings",
          type: "scatter",
          data: metric.points.map((p) => [dayTime(p.date), p.value]),
          symbolSize: 6,
          itemStyle: { color: theme.context, borderColor: theme.surface, borderWidth: 1 },
          z: 2,
        },
        {
          name: "7-day average",
          type: "line",
          data: metric.points.map((p) => [dayTime(p.date), p.average_7d]),
          showSymbol: false,
          lineStyle: { width: 2, color: theme.accent, cap: "round", join: "round" },
          itemStyle: { color: theme.accent },
          z: 3,
        },
      ],
    };
  }, [metric, theme]);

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
            7-day average
          </Text>
        </Group>
        <Group gap={6}>
          <Box w={12} h={8} style={{ background: theme.context, opacity: 0.35 }} />
          <Text size="xs" c="dimmed">
            Normal range
          </Text>
        </Group>
      </Group>
      <EChart
        option={option}
        height={200}
        label={`${metric.name}: readings, 7-day average and normal range`}
      />
    </Box>
  );
}
