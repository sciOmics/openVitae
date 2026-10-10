import { Stack, Text } from "@mantine/core";
import { useMemo } from "react";
import { useChartTheme, type ChartTheme } from "../../hooks/useChartTheme";
import { paceSeries, speedSeries, type Columns } from "../../lib/streams";
import { formatDuration, metresToUnit, type DistanceUnit } from "../../lib/units";
import { EChart, type ChartOption } from "../charts/EChart";

type Series = (number | null)[];

type Chart = {
  key: string;
  title: string;
  values: Series;
  format: (value: number) => string;
  /** Pace reads better with faster (smaller) values at the top. */
  inverse?: boolean;
  area?: boolean;
  range?: [number, number];
};

type XAxis = { kind: "distance" | "time"; values: Series; unit: string };

/** Distance along the way when it's known, else minutes from the start. */
function xAxis(columns: Columns, unit: DistanceUnit): XAxis {
  const dist = columns.dist ?? [];
  if (dist.some((d) => d != null)) {
    return {
      kind: "distance",
      values: dist.map((d) => (d == null ? null : metresToUnit(d, unit))),
      unit,
    };
  }
  return { kind: "time", values: (columns.t ?? []).map((t) => (t == null ? null : t / 60)), unit: "min" };
}

function percentile(sorted: number[], p: number): number {
  const position = (sorted.length - 1) * p;
  const below = Math.floor(position);
  const above = Math.min(below + 1, sorted.length - 1);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
}

/** A y range that ignores the odd spike: the middle 96% of values, with a little room. */
function robustRange(values: Series): [number, number] | undefined {
  const known = values.filter((v): v is number => v != null).sort((a, b) => a - b);
  if (known.length < 10) return undefined;
  const low = percentile(known, 0.02);
  const high = percentile(known, 0.98);
  const pad = (high - low) * 0.1 || 1;
  return [low - pad, high + pad];
}

function formatX(x: number, axis: XAxis): string {
  return axis.kind === "distance" ? `${x.toFixed(2)} ${axis.unit}` : formatDuration(x * 60);
}

function chartOption(chart: Chart, axis: XAxis, theme: ChartTheme, last: boolean): ChartOption {
  const data: [number, number | null][] = [];
  axis.values.forEach((x, i) => {
    if (x != null) data.push([x, chart.values[i]]);
  });
  const xMax = data.length ? data[data.length - 1][0] : 1;
  return {
    animation: false,
    // The same fixed margin on every chart, so their plots line up above one another.
    grid: { left: 76, right: 12, top: 8, bottom: last ? 24 : 4, outerBoundsMode: "none" },
    xAxis: {
      type: "value",
      min: 0,
      max: xMax,
      axisLine: { lineStyle: { color: theme.axis } },
      axisTick: { show: false },
      axisLabel: last
        ? {
            color: theme.textMuted,
            hideOverlap: true,
            formatter: (x: number) =>
              axis.kind === "distance" ? `${Number(x.toFixed(1))} ${axis.unit}` : formatDuration(x * 60),
          }
        : { show: false },
      splitLine: { show: false },
    },
    yAxis: {
      type: "value",
      inverse: chart.inverse,
      scale: true,
      min: chart.range?.[0],
      max: chart.range?.[1],
      splitNumber: 3,
      axisLabel: {
        color: theme.textMuted,
        formatter: (v: number) => chart.format(v),
        // A clipped range ends at odd values; label only the round ticks inside it.
        showMinLabel: chart.range ? false : undefined,
        showMaxLabel: chart.range ? false : undefined,
      },
      splitLine: { lineStyle: { color: theme.grid, width: 1 } },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "line", lineStyle: { color: theme.axis, width: 1 } },
      backgroundColor: theme.tooltip,
      borderColor: theme.tooltipBorder,
      padding: [6, 8],
      formatter: (params: unknown) => {
        const [point] = params as { value: [number, number | null] }[];
        if (!point) return "";
        const [x, y] = point.value;
        const value = y == null ? "–" : chart.format(y);
        return (
          `<div style="color:${theme.textSecondary};font-size:12px">${formatX(x, axis)}</div>` +
          `<b style="color:${theme.textPrimary}">${value}</b>` +
          ` <span style="color:${theme.textSecondary}">${chart.title.toLowerCase()}</span>`
        );
      },
    },
    series: [
      {
        name: chart.title,
        type: "line",
        data,
        showSymbol: false,
        sampling: "lttb",
        lineStyle: {
          width: 2,
          color: chart.area ? theme.context : theme.accent,
          cap: "round",
          join: "round",
        },
        itemStyle: { color: chart.area ? theme.context : theme.accent },
        // Filled down to the bottom of the axis, which starts near the lowest point, not 0.
        areaStyle: chart.area ? { color: theme.context, opacity: 0.25, origin: "start" } : undefined,
      },
    ],
  };
}

/**
 * Pace (speed for rides), heart rate and elevation along the activity: one small chart each,
 * on the same distance axis, so hovering one shows the same point on the others.
 */
export function StreamCharts({
  columns,
  distanceUnit,
  showSpeed,
}: {
  columns: Columns;
  distanceUnit: DistanceUnit;
  showSpeed: boolean;
}) {
  const theme = useChartTheme();
  const charts = useMemo(() => {
    const result: Chart[] = [];
    const hasDistance = (columns.dist ?? []).some((d) => d != null);
    if (hasDistance) {
      if (showSpeed) {
        const speed = speedSeries(columns, distanceUnit);
        const unit = distanceUnit === "km" ? "km/h" : "mph";
        result.push({
          key: "speed",
          title: "Speed",
          values: speed,
          format: (v) => `${v.toFixed(1)} ${unit}`,
          range: robustRange(speed),
        });
      } else {
        const pace = paceSeries(columns, distanceUnit);
        result.push({
          key: "pace",
          title: "Pace",
          values: pace,
          format: (v) => `${formatDuration(v)} /${distanceUnit}`,
          inverse: true,
          range: robustRange(pace),
        });
      }
    }
    if ((columns.hr ?? []).some((v) => v != null)) {
      result.push({ key: "hr", title: "Heart rate", values: columns.hr, format: (v) => `${Math.round(v)} bpm` });
    }
    if ((columns.alt ?? []).some((v) => v != null)) {
      result.push({
        key: "alt",
        title: "Elevation",
        values: columns.alt,
        format: (v) => `${Math.round(v)} m`,
        area: true,
      });
    }
    return result;
  }, [columns, distanceUnit, showSpeed]);
  const axis = useMemo(() => xAxis(columns, distanceUnit), [columns, distanceUnit]);
  const options = useMemo(
    () => charts.map((chart, i) => chartOption(chart, axis, theme, i === charts.length - 1)),
    [charts, axis, theme],
  );

  if (charts.length === 0) return null;
  return (
    <Stack gap="xs">
      {charts.map((chart, i) => (
        <div key={chart.key}>
          <Text size="sm" fw={600}>
            {chart.title}
          </Text>
          <EChart
            option={options[i]}
            height={i === charts.length - 1 ? 150 : 120}
            label={`${chart.title} along the ${axis.kind === "distance" ? "route" : "activity"}`}
            group="activity-streams"
          />
        </div>
      ))}
    </Stack>
  );
}
