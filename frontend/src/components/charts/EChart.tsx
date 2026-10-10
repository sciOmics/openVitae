import type { EChartsCoreOption } from "echarts/core";
import { lazy, Suspense } from "react";

export type ChartOption = EChartsCoreOption;

// ECharts is most of the app's code: it's loaded with the first chart, not when the app starts.
const Canvas = lazy(() => import("./EChartCanvas").then((m) => ({ default: m.EChartCanvas })));

/** A chart: renders ``option`` and follows the size of its box. */
export function EChart(props: {
  option: ChartOption;
  height: number;
  /** What the chart shows, for screen readers. */
  label: string;
  /** Charts in the same group share their hover position (same x values). */
  group?: string;
}) {
  return (
    <Suspense fallback={<div style={{ width: "100%", height: props.height }} />}>
      <Canvas {...props} />
    </Suspense>
  );
}
