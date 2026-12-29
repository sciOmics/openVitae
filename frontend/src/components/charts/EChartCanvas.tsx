import { BarChart, LineChart, ScatterChart } from "echarts/charts";
import {
  GridComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useReducedMotion } from "@mantine/hooks";
import { useEffect, useRef } from "react";

// Register only the pieces we use, which keeps the bundle small.
echarts.use([
  BarChart,
  LineChart,
  ScatterChart,
  GridComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
  CanvasRenderer,
]);

/** A thin wrapper around an ECharts instance: renders ``option`` and follows the size of its box.
 * Loaded with the first chart (see EChart). */
export function EChartCanvas({
  option,
  height,
  label,
  group,
}: {
  option: echarts.EChartsCoreOption;
  height: number;
  /** What the chart shows, for screen readers. */
  label: string;
  /** Charts in the same group share their hover position (same x values). */
  group?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const element = container.current!;
    const instance = echarts.init(element);
    chart.current = instance;
    if (group) {
      instance.group = group;
      echarts.connect(group);
    }
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, [group]);

  // Bars and lines grow into place, unless the device asks for less motion.
  const still = useReducedMotion();
  useEffect(() => {
    chart.current?.setOption(still ? { ...option, animation: false } : option, { notMerge: true });
  }, [option, still]);

  return <div ref={container} role="img" aria-label={label} style={{ width: "100%", height }} />;
}
