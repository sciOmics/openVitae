import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Modal,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPlus, IconX } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useActivityTypes } from "../api/activities";
import {
  useChartSeries,
  useCreateChart,
  useDeleteChart,
  useSavedCharts,
  useUpdateChart,
} from "../api/charts";
import type { ChartSeries, SavedChart } from "../api/client";
import { useMetrics } from "../api/measurements";
import { EChart, type ChartOption } from "../components/charts/EChart";
import { useChartTheme, type ChartTheme } from "../hooks/useChartTheme";
import { useUnits } from "../hooks/useUnits";
import {
  BUCKETS,
  MAX_SERIES,
  MEASURES,
  RANGES,
  SMOOTHING,
  TRAINING_CATEGORIES,
  formatValue,
  groupByUnit,
  joinSeries,
  paramsFromSpec,
  rollingMean,
  seriesDisplay,
  specDates,
  specFromParams,
  splitSeries,
  tableRows,
  type Bucket,
  type ChartSpec,
  type Display,
  type RangeKey,
  type Smoothing,
} from "../lib/charts";
import { formatDayLabel, todayIso } from "../lib/dates";
import { dayTime } from "../lib/insights";
import { METRIC_GROUPS } from "../lib/metrics";
import { useShownMetrics } from "../lib/shownMetrics";

/** A series ready to draw: its data, how to show its values, and its colour slot. */
type Drawn = { index: number; data: ChartSeries; display: Display };

function isoOf(ms: number): string {
  return todayIso(new Date(ms));
}

/** "Tue, Sep 15", "Week of Sep 14" or "September 2026", for a point's date. */
function pointLabel(iso: string, bucket: Bucket): string {
  if (bucket === "month") {
    return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }
  return bucket === "week" ? `Week of ${formatDayLabel(iso)}` : formatDayLabel(iso);
}

function chartOption(group: Drawn[], theme: ChartTheme, spec: ChartSpec, span: { start: number; end: number }): ChartOption {
  const training = group.some((s) => s.data.kind === "training");
  const bars = group.length === 1 && training && !spec.smoothing;
  const longRange = span.end - span.start > 400 * 86_400_000;
  const display = group[0].display;
  const series = group.flatMap(({ index, data, display: shown }): Record<string, unknown>[] => {
    const color = theme.categorical[index];
    const raw = data.points.map((p) => [dayTime(p.date), shown.toDisplay(p.value)]);
    if (spec.smoothing) {
      const smooth = rollingMean(data.points, spec.smoothing).map((p) => [dayTime(p.date), shown.toDisplay(p.value)]);
      return [
        {
          id: `${index}-raw`,
          name: data.label,
          type: "scatter",
          data: raw,
          symbolSize: 5,
          itemStyle: { color, opacity: 0.35 },
        },
        {
          id: `${index}-avg`,
          name: data.label,
          type: "line",
          data: smooth,
          showSymbol: false,
          lineStyle: { width: 2, color, cap: "round", join: "round" },
          itemStyle: { color },
        },
      ];
    }
    if (bars) {
      return [
        {
          id: `${index}-raw`,
          name: data.label,
          type: "bar",
          data: raw,
          itemStyle: { color, borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 16,
        },
      ];
    }
    return [
      {
        id: `${index}-raw`,
        name: data.label,
        type: "line",
        data: raw,
        showSymbol: raw.length <= 60,
        symbolSize: 6,
        lineStyle: { width: 2, color, cap: "round", join: "round" },
        itemStyle: { color, borderColor: theme.surface, borderWidth: 1 },
      },
    ];
  });

  return {
    animationDuration: 300,
    grid: { left: 4, right: 12, top: 12, bottom: 4, containLabel: true },
    xAxis: {
      type: "time",
      min: span.start,
      max: span.end,
      axisLine: { lineStyle: { color: theme.axis } },
      axisTick: { show: false },
      axisLabel: {
        color: theme.textMuted,
        hideOverlap: true,
        formatter: (ms: number) =>
          new Date(ms).toLocaleDateString(
            undefined,
            longRange ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" },
          ),
      },
      splitLine: { show: false },
    },
    yAxis: {
      type: "value",
      scale: !training,
      min: training ? 0 : undefined,
      splitNumber: 4,
      axisLabel: {
        color: theme.textMuted,
        formatter: (v: number) => (display.unit && display.unit !== "%" ? `${v} ${display.unit}` : `${v}${display.unit}`),
      },
      splitLine: { lineStyle: { color: theme.grid, width: 1 } },
    },
    tooltip: {
      trigger: "axis",
      axisPointer: bars
        ? { type: "shadow", shadowStyle: { color: theme.grid, opacity: 0.4 } }
        : { type: "line", lineStyle: { color: theme.axis, width: 1 } },
      backgroundColor: theme.tooltip,
      borderColor: theme.tooltipBorder,
      padding: [6, 8],
      formatter: (params: unknown) => {
        const shown = params as { seriesId: string; value: [number, number] }[];
        if (!shown.length) return "";
        const iso = isoOf(shown[0].value[0]);
        const anyTraining = group.some((s) => s.data.kind === "training" && shown.some((p) => p.seriesId.startsWith(`${s.index}-`)));
        const rows = group
          .map(({ index, data, display: own }) => {
            const raw = shown.find((p) => p.seriesId === `${index}-raw`);
            const avg = shown.find((p) => p.seriesId === `${index}-avg`);
            if (!raw && !avg) return "";
            const value = raw ? formatValue(raw.value[1], own) : "";
            const average = avg ? `${raw ? " · " : ""}average ${formatValue(avg.value[1], own)}` : "";
            return (
              `<div style="display:flex;align-items:center;gap:6px;margin-top:2px">` +
              `<span style="width:8px;height:8px;border-radius:2px;background:${theme.categorical[index]}"></span>` +
              `<b style="color:${theme.textPrimary}">${value}</b>` +
              `<span style="color:${theme.textSecondary}">${average}${group.length > 1 ? ` ${data.label}` : ""}</span></div>`
            );
          })
          .join("");
        return (
          `<div style="color:${theme.textSecondary};font-size:12px">${pointLabel(iso, anyTraining ? spec.bucket : "day")}</div>` +
          rows
        );
      },
    },
    series,
  };
}

/** One chart: the series that share a unit, with a legend when there's more than one. */
function SeriesChart({ group, spec, span }: { group: Drawn[]; spec: ChartSpec; span: { start: number; end: number } }) {
  const theme = useChartTheme();
  const option = useMemo(() => chartOption(group, theme, spec, span), [group, theme, spec, span]);
  const empty = group.every((s) => s.data.points.length === 0);
  return (
    <div>
      <Group gap="md" mb={4}>
        {group.map(({ index, data }) => (
          <Group key={index} gap={6} wrap="nowrap">
            <div style={{ width: 10, height: 10, borderRadius: 2, background: theme.categorical[index], flexShrink: 0 }} />
            <Text size="sm" fw={500}>
              {data.label}
            </Text>
          </Group>
        ))}
      </Group>
      {empty ? (
        <Text size="sm" c="dimmed" py="md">
          Nothing recorded in this period.
        </Text>
      ) : (
        <EChart
          option={option}
          height={200}
          label={group.map((s) => s.data.label).join(", ")}
          group="chart-builder"
        />
      )}
    </div>
  );
}

/** The values as a table, newest first: the chart's text alternative. Scrolls sideways
 * when the columns don't fit. */
function SeriesTable({ drawn, spec }: { drawn: Drawn[]; spec: ChartSpec }) {
  const rows = tableRows(drawn.map((s) => s.data));
  if (rows.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        Nothing recorded in this period.
      </Text>
    );
  }
  const totals = drawn.some((s) => s.data.kind === "training");
  return (
    <>
      <Table.ScrollContainer minWidth={130 + 120 * drawn.length} maxHeight={480}>
        <Table verticalSpacing={4} fz="sm" stickyHeader style={{ fontVariantNumeric: "tabular-nums" }}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Date</Table.Th>
              {drawn.map((s) => (
                <Table.Th key={s.index} ta="right">
                  {s.data.label}
                  {s.data.kind === "training" && (
                    <Text span size="xs" c="dimmed" display="block" fw={400}>
                      per {spec.bucket}
                    </Text>
                  )}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.date}>
                <Table.Td style={{ whiteSpace: "nowrap" }}>{formatDayLabel(row.date)}</Table.Td>
                {row.values.map((value, i) => (
                  <Table.Td key={drawn[i].index} ta="right" style={{ whiteSpace: "nowrap" }}>
                    {value == null ? "–" : formatValue(drawn[i].display.toDisplay(value), drawn[i].display)}
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {totals && spec.bucket !== "day" && (
        <Text size="xs" c="dimmed">
          Totals per {spec.bucket} are shown on the {spec.bucket}'s first day.
        </Text>
      )}
    </>
  );
}

function SaveChartModal({
  opened,
  initialName,
  onClose,
  onSave,
  saving,
}: {
  opened: boolean;
  initialName: string;
  onClose: () => void;
  onSave: (name: string) => void;
  saving: boolean;
}) {
  const [name, setName] = useState(initialName);
  return (
    <Modal opened={opened} onClose={onClose} title="Save this chart">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <Stack>
          <TextInput label="Name" data-autofocus value={name} onChange={(e) => setName(e.currentTarget.value)} />
          <Button type="submit" loading={saving} disabled={!name.trim()}>
            Save
          </Button>
        </Stack>
      </form>
    </Modal>
  );
}

/** Any measurement or training total over time: up to three series, a range, a grouping and an
 * average, kept in the address (so the back button and bookmarks work) and savable by name. */
export function ChartsPage() {
  const [params, setParams] = useSearchParams();
  const spec = useMemo(() => specFromParams(params), [params]);
  const chartId = params.get("chart");
  const units = useUnits();
  const metrics = useMetrics();
  const { shown } = useShownMetrics();
  const types = useActivityTypes();
  const saved = useSavedCharts();
  const create = useCreateChart();
  const update = useUpdateChart();
  const remove = useDeleteChart();
  const theme = useChartTheme();
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<"chart" | "table">("chart");
  const today = todayIso();
  const dates = useMemo(() => specDates(spec, today), [spec, today]);
  const results = useChartSeries(spec.series, dates, spec.bucket);
  const current = saved.data?.find((c) => c.id === chartId) ?? null;

  function change(next: Partial<ChartSpec>, keepChart = true) {
    const merged = paramsFromSpec({ ...spec, ...next });
    if (keepChart && chartId) merged.set("chart", chartId);
    setParams(merged);
  }

  function open(chart: SavedChart) {
    const next = paramsFromSpec({
      ...chart.spec,
      range: chart.spec.range as RangeKey,
      start: chart.spec.start ?? null,
      end: chart.spec.end ?? null,
      smoothing: chart.spec.smoothing as Smoothing,
    });
    next.set("chart", chart.id);
    setParams(next);
  }

  const whatOptions = [
    ...METRIC_GROUPS.map((group) => ({
      group: group.label,
      items: (metrics.data ?? [])
        // A measurement turned off stays offered on a chart that already draws it.
        .filter(
          (m) =>
            m.category === group.key &&
            ((!m.archived && shown(m.key)) || spec.series.includes(`measurement:${m.key}`)),
        )
        .map((m) => ({ value: `measurement:${m.key}`, label: m.name })),
    })).filter((group) => group.items.length > 0),
    { group: "Training", items: MEASURES.map((m) => ({ value: `training:${m.value}`, label: m.label })) },
  ];
  const scopeOptions = [
    { group: "All", items: [{ value: "all", label: "All training" }] },
    { group: "Kinds", items: TRAINING_CATEGORIES.map((c) => ({ value: `category:${c.value}`, label: c.label })) },
    {
      group: "Types",
      items: (types.data ?? []).filter((t) => !t.archived).map((t) => ({ value: `type:${t.key}`, label: t.name })),
    },
  ];

  const { distance, mass } = units;
  const drawn = useMemo(() => {
    const ready: Drawn[] = [];
    results.data.forEach((data, index) => {
      if (data) ready.push({ index, data, display: seriesDisplay(spec.series[index], data.unit, { distance, mass }) });
    });
    return ready;
  }, [results.data, spec.series, distance, mass]);
  const groups = useMemo(() => groupByUnit(drawn), [drawn]);
  const span = useMemo(() => {
    const first = Math.min(...drawn.flatMap((s) => s.data.points.map((p) => dayTime(p.date))));
    return {
      start: spec.range === "all" && Number.isFinite(first) ? first : dayTime(dates.start),
      end: dayTime(dates.end),
    };
  }, [drawn, spec.range, dates]);
  const error = results.error ?? create.error ?? update.error ?? remove.error;
  const anyTraining = spec.series.some((key) => key.startsWith("training:"));

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between" align="flex-end">
          <Title order={2}>{current ? current.name : "Charts"}</Title>
          {current && (
            <Text size="sm" c="dimmed">
              Saved chart
            </Text>
          )}
        </Group>
        {saved.data && saved.data.length > 0 && (
          <Group gap="xs">
            {saved.data.map((chart) => (
              <Button
                key={chart.id}
                size="compact-sm"
                variant={chart.id === chartId ? "filled" : "light"}
                onClick={() => open(chart)}
              >
                {chart.name}
              </Button>
            ))}
          </Group>
        )}

        <Card withBorder padding="sm">
          <Stack gap="sm">
            {spec.series.map((key, index) => {
              const { what, scope } = splitSeries(key);
              return (
                <Group key={index} gap="xs" wrap="nowrap" align="flex-end">
                  <div
                    aria-hidden
                    style={{
                      width: 10,
                      alignSelf: "stretch",
                      borderRadius: 2,
                      background: theme.categorical[index],
                      flexShrink: 0,
                    }}
                  />
                  <SimpleGrid cols={scope === null ? 1 : 2} spacing="xs" style={{ flex: 1, minWidth: 0 }}>
                    <Select
                      label={index === 0 ? "Show" : `And`}
                      aria-label={`Series ${index + 1}`}
                      data={whatOptions}
                      value={what}
                      searchable
                      allowDeselect={false}
                      onChange={(value) => {
                        if (!value) return;
                        const series = [...spec.series];
                        series[index] = joinSeries(value, scope);
                        change({ series });
                      }}
                    />
                    {scope !== null && (
                      <Select
                        label="Of"
                        aria-label={`Series ${index + 1} training`}
                        data={scopeOptions}
                        value={scope}
                        searchable
                        allowDeselect={false}
                        onChange={(value) => {
                          if (!value) return;
                          const series = [...spec.series];
                          series[index] = joinSeries(what, value);
                          change({ series });
                        }}
                      />
                    )}
                  </SimpleGrid>
                  {spec.series.length > 1 && (
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size="lg"
                      aria-label={`Remove series ${index + 1}`}
                      onClick={() => change({ series: spec.series.filter((_, i) => i !== index) })}
                    >
                      <IconX size={16} />
                    </ActionIcon>
                  )}
                </Group>
              );
            })}
            {spec.series.length < MAX_SERIES && (
              <Button
                variant="subtle"
                size="compact-sm"
                leftSection={<IconPlus size={14} />}
                style={{ alignSelf: "flex-start" }}
                onClick={() => change({ series: [...spec.series, "training:distance:all"] })}
              >
                Add a series
              </Button>
            )}
            <SimpleGrid cols={anyTraining ? 3 : 2} spacing="xs">
              <Select
                label="Range"
                data={RANGES}
                value={spec.range}
                allowDeselect={false}
                onChange={(value) =>
                  value &&
                  change(
                    value === "custom"
                      ? { range: "custom", start: dates.start, end: dates.end }
                      : { range: value as RangeKey },
                  )
                }
              />
              {anyTraining && (
                <Select
                  label="Totals per"
                  data={BUCKETS}
                  value={spec.bucket}
                  allowDeselect={false}
                  onChange={(value) => value && change({ bucket: value as Bucket })}
                />
              )}
              <Select
                label="Average over"
                data={SMOOTHING.map((s) => ({ value: String(s.value), label: s.label }))}
                value={String(spec.smoothing)}
                allowDeselect={false}
                onChange={(value) => value && change({ smoothing: Number(value) as Smoothing })}
              />
            </SimpleGrid>
            {spec.range === "custom" && (
              <SimpleGrid cols={2} spacing="xs">
                <TextInput
                  label="From"
                  type="date"
                  value={spec.start ?? ""}
                  onChange={(e) => e.currentTarget.value && change({ start: e.currentTarget.value })}
                />
                <TextInput
                  label="To"
                  type="date"
                  value={spec.end ?? ""}
                  onChange={(e) => e.currentTarget.value && change({ end: e.currentTarget.value })}
                />
              </SimpleGrid>
            )}
          </Stack>
        </Card>

        {error && <Alert color="red">{error.message}</Alert>}
        <Card withBorder padding="sm">
          <Stack gap="md" style={{ opacity: results.placeholder ? 0.5 : 1 }}>
            <SegmentedControl
              size="xs"
              data={[
                { value: "chart", label: "Chart" },
                { value: "table", label: "Table" },
              ]}
              value={view}
              onChange={(value) => setView(value as "chart" | "table")}
            />
            {results.pending || !units.ready ? (
              <Center py="xl">
                <Loader />
              </Center>
            ) : view === "chart" ? (
              groups.map((group) => <SeriesChart key={group[0].index} group={group} spec={spec} span={span} />)
            ) : (
              <SeriesTable drawn={drawn} spec={spec} />
            )}
            {spec.smoothing > 0 && view === "chart" && (
              <Text size="xs" c="dimmed">
                Dots are the values; the line is their average over the {spec.smoothing} days up to each.
              </Text>
            )}
          </Stack>
        </Card>

        <Group gap="xs">
          {current ? (
            <>
              <Button
                variant="light"
                loading={update.isPending}
                onClick={() =>
                  update.mutate(
                    { id: current.id, body: { spec } },
                    { onSuccess: () => notifications.show({ message: "Chart saved" }) },
                  )
                }
              >
                Save changes
              </Button>
              <Button variant="default" onClick={() => setSaving(true)}>
                Save as new
              </Button>
              <Button
                variant="subtle"
                color="red"
                loading={remove.isPending}
                onClick={() =>
                  remove.mutate(current.id, {
                    onSuccess: () => {
                      const next = new URLSearchParams(params);
                      next.delete("chart");
                      setParams(next);
                    },
                  })
                }
              >
                Delete
              </Button>
            </>
          ) : (
            <Button variant="light" onClick={() => setSaving(true)}>
              Save chart
            </Button>
          )}
        </Group>
      </Stack>
      <SaveChartModal
        key={String(saving)}
        opened={saving}
        initialName={current ? `${current.name} (copy)` : ""}
        saving={create.isPending}
        onClose={() => setSaving(false)}
        onSave={(name) =>
          create.mutate(
            { name, spec },
            {
              onSuccess: (chart) => {
                setSaving(false);
                open(chart);
                notifications.show({ message: "Chart saved" });
              },
            },
          )
        }
      />
    </Container>
  );
}
