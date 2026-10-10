import { useMemo } from "react";
import type { WeekRunning } from "../../api/client";
import { useChartTheme } from "../../hooks/useChartTheme";
import { metresToUnit, type DistanceUnit } from "../../lib/units";
import { EChart, type ChartOption } from "../charts/EChart";

function weekLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Running distance per week around a symptom, with the weeks it lasted shaded, so a jump in
 * distance before it stands out.
 */
export function RunningAroundChart({
  weeks,
  from,
  until,
  unit,
}: {
  weeks: WeekRunning[];
  /** First and last week (their start days) the symptom lasted. */
  from: string;
  until: string;
  unit: DistanceUnit;
}) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(
    () => ({
      animationDuration: 300,
      grid: { left: 4, right: 4, top: 16, bottom: 4, containLabel: true },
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
          const index = (params as { dataIndex: number }[])[0]?.dataIndex ?? 0;
          const week = weeks[index];
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">Week of ${weekLabel(week.week_start)}</div>` +
            `<b style="color:${theme.textPrimary}">${metresToUnit(week.run_distance_m, unit).toFixed(1)} ${unit}</b>` +
            ` <span style="color:${theme.textSecondary}">running</span>`
          );
        },
      },
      series: [
        {
          name: "Running",
          type: "bar",
          data: weeks.map((w) => Number(metresToUnit(w.run_distance_m, unit).toFixed(1))),
          itemStyle: { color: theme.accent, borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 22,
          markArea: {
            silent: true,
            itemStyle: { color: theme.context, opacity: 0.18 },
            label: { show: true, position: "insideTop", color: theme.textSecondary, fontSize: 11 },
            data: [[{ xAxis: from, name: "symptom" }, { xAxis: until }]],
          },
        },
      ],
    }),
    [weeks, from, until, unit, theme],
  );
  return <EChart option={option} height={200} label={`Running per week in ${unit} around the symptom`} />;
}
