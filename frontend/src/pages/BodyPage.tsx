import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Center,
  Chip,
  Container,
  Grid,
  Group,
  Loader,
  NumberInput,
  ScrollArea,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconAdjustmentsHorizontal, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { Metric, SeriesPoint } from "../api/client";
import { useGoals } from "../api/goals";
import {
  useLogMeasurements,
  useMeasurementSeries,
  useMeasurementSummary,
  useMetrics,
} from "../api/measurements";
import { useProfile } from "../api/profile";
import { MetricChart } from "../components/body/MetricChart";
import { MetricSummary } from "../components/body/MetricSummary";
import { MetricChoices } from "../components/body/MetricChoices";
import { AddReadingModal, EditReadingModal } from "../components/body/ReadingModals";
import { BottomSheet } from "../components/BottomSheet";
import { useUnits } from "../hooks/useUnits";
import { addDays, formatDayLabel, nowTime, todayIso } from "../lib/dates";
import { formatMetric, metricDisplay } from "../lib/metrics";
import { offeredMetrics, useShownMetrics } from "../lib/shownMetrics";
import type { MassUnit } from "../lib/units";

const RANGES = [
  { value: "30", label: "1M" },
  { value: "91", label: "3M" },
  { value: "182", label: "6M" },
  { value: "365", label: "1Y" },
  { value: "all", label: "All" },
];

/** Weight and body fat from one step on the scale, saved together (either one alone, when
 * the other is turned off). */
function WeighInCard({ weightUnit, withWeight, withFat }: { weightUnit: MassUnit; withWeight: boolean; withFat: boolean }) {
  const create = useLogMeasurements();
  const weight = metricDisplay("body_weight", weightUnit);
  const form = useForm({
    mode: "controlled",
    initialValues: { weight: "" as number | string, bodyFat: "" as number | string, date: todayIso() },
    validate: {
      weight: (value, values) =>
        withWeight && value === "" && values.bodyFat === ""
          ? withFat
            ? "Enter weight, body fat or both"
            : "Enter your weight"
          : null,
      bodyFat: (value) => (!withWeight && value === "" ? "Enter your body fat" : null),
    },
  });

  function save(values: typeof form.values) {
    const time = values.date === todayIso() ? nowTime() : null;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const readings = [
      values.weight !== "" && {
        metric: "body_weight",
        value: weight.fromDisplay(Number(values.weight)),
      },
      values.bodyFat !== "" && { metric: "body_fat", value: Number(values.bodyFat) },
    ].filter((r): r is { metric: string; value: number } => Boolean(r));
    const label = [
      values.weight !== "" && `${values.weight} ${weight.unit}`,
      values.bodyFat !== "" && `${values.bodyFat}% body fat`,
    ]
      .filter(Boolean)
      .join(", ");
    create.mutate(
      {
        readings: readings.map((r) => ({ ...r, date: values.date, time, timezone })),
        label: `Weigh-in: ${label}`,
      },
      {
        onSuccess: ({ kept }) => {
          notifications.show({
            message: kept ? "Weigh-in saved on this phone: it's sent once you're back online" : "Weigh-in saved",
          });
          form.setValues({ weight: "", bodyFat: "" });
        },
      },
    );
  }

  return (
    <Card withBorder>
      <form onSubmit={form.onSubmit(save)}>
        <Stack gap="sm">
          <Text fw={600}>Weigh-in</Text>
          {create.isError && <Alert color="red">{create.error.message}</Alert>}
          {/* On a phone the date gets a row of its own: a third of the width is too narrow. */}
          <Grid gap="xs">
            {withWeight && (
              <Grid.Col span={{ base: withFat ? 6 : 12, xs: withFat ? 4 : 6 }}>
                <NumberInput
                  label={`Weight (${weight.unit})`}
                  decimalScale={1}
                  inputMode="decimal"
                  hideControls
                  {...form.getInputProps("weight")}
                />
              </Grid.Col>
            )}
            {withFat && (
              <Grid.Col span={{ base: withWeight ? 6 : 12, xs: withWeight ? 4 : 6 }}>
                <NumberInput
                  label="Body fat (%)"
                  decimalScale={1}
                  inputMode="decimal"
                  hideControls
                  {...form.getInputProps("bodyFat")}
                />
              </Grid.Col>
            )}
            <Grid.Col span={{ base: 12, xs: withWeight && withFat ? 4 : 6 }}>
              <TextInput label="Date" type="date" {...form.getInputProps("date")} />
            </Grid.Col>
          </Grid>
          <Button type="submit" loading={create.isPending}>
            Save weigh-in
          </Button>
        </Stack>
      </form>
    </Card>
  );
}

// Readings listed at first, and added with each "Show more".
const READINGS_AT_A_TIME = 20;

function ReadingsTable({
  points,
  metric,
  weightUnit,
  onOpen,
}: {
  points: SeriesPoint[];
  metric: Metric;
  weightUnit: MassUnit;
  onOpen: (point: SeriesPoint) => void;
}) {
  const display = metricDisplay(metric.key, weightUnit);
  const [shown, setShown] = useState(READINGS_AT_A_TIME);
  const newestFirst = [...points].reverse();
  return (
    <>
      <Table highlightOnHover verticalSpacing="xs" style={{ fontVariantNumeric: "tabular-nums" }}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Date</Table.Th>
            <Table.Th ta="right">Reading</Table.Th>
            <Table.Th ta="right">Trend</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {newestFirst.slice(0, shown).map((point) => (
            <Table.Tr
              key={point.id}
              onClick={() => onOpen(point)}
              // Reachable by keyboard too: Tab to a row, Enter or Space to edit it.
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpen(point);
                }
              }}
              aria-label={`Edit reading from ${formatDayLabel(point.date)}`}
              style={{ cursor: "pointer" }}
            >
              <Table.Td>
                {formatDayLabel(point.date)}
                {point.time && (
                  <Text span c="dimmed" size="sm">
                    {" "}
                    {point.time.slice(0, 5)}
                  </Text>
                )}
              </Table.Td>
              <Table.Td ta="right">{formatMetric(point.value, display)}</Table.Td>
              <Table.Td ta="right" c="dimmed">
                {formatMetric(point.trend, display)}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {newestFirst.length > shown && (
        <Group justify="space-between" mt="xs">
          <Text size="sm" c="dimmed">
            The newest {shown} of {newestFirst.length}
          </Text>
          <Button variant="default" size="xs" onClick={() => setShown((n) => n + READINGS_AT_A_TIME * 5)}>
            Show more
          </Button>
        </Group>
      )}
    </>
  );
}

export function BodyPage() {
  const units = useUnits();
  const profile = useProfile();
  const metrics = useMetrics();
  const { shown } = useShownMetrics();
  const [chosen, setChosen] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [range, setRange] = useState("91");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<SeriesPoint | null>(null);
  const goals = useGoals();
  const summary = useMeasurementSummary();
  // Numbers a watch records (sleep, steps…) are offered once there are readings of them, and
  // measurements turned off not at all.
  const withReadings = new Set(summary.data?.map((s) => s.metric));
  const offered = offeredMetrics(metrics.data ?? [], shown, withReadings);
  // The one picked, while it's offered; else the first (body weight, unless it's turned off).
  const metricKey = offered.find((m) => m.key === chosen)?.key ?? offered[0]?.key ?? "body_weight";
  const series = useMeasurementSeries(metricKey);

  if (!metrics.data || !units.ready) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const metric = metrics.data.find((m) => m.key === metricKey)!;
  const display = metricDisplay(metricKey, units.mass);
  // The nearest open goal for this measurement, drawn on the chart.
  const goal = goals.data?.find(
    (g) => g.kind === "metric" && g.metric === metricKey && !g.archived && !g.achieved_on,
  );
  const allPoints = series.data?.metric.key === metricKey ? series.data.points : [];
  const cutoff = range === "all" ? null : addDays(todayIso(), -Number(range));
  const visible = cutoff ? allPoints.filter((p) => p.date >= cutoff) : allPoints;

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Body</Title>
          <Button variant="default" leftSection={<IconPlus size={18} />} onClick={() => setAdding(true)}>
            Add reading
          </Button>
        </Group>

        {(shown("body_weight") || shown("body_fat")) && (
          <WeighInCard
            // A fresh form when a field comes or goes.
            key={`${shown("body_weight")} ${shown("body_fat")}`}
            weightUnit={units.mass}
            withWeight={shown("body_weight")}
            withFat={shown("body_fat")}
          />
        )}

        {/* One filter row; it scopes the chart and the table below it. */}
        <Stack gap="xs">
          <Group gap="xs" wrap="nowrap">
            <ScrollArea type="never" style={{ flex: 1 }}>
              <Chip.Group value={metricKey} onChange={(value) => setChosen(value as string)}>
                <Group gap="xs" wrap="nowrap">
                  {offered.map((m) => (
                    <Chip key={m.key} value={m.key} size="sm">
                      {m.name}
                    </Chip>
                  ))}
                </Group>
              </Chip.Group>
            </ScrollArea>
            <ActionIcon variant="subtle" color="gray" aria-label="Choose measurements" onClick={() => setChoosing(true)}>
              <IconAdjustmentsHorizontal size={18} />
            </ActionIcon>
          </Group>
          <SegmentedControl data={RANGES} value={range} onChange={setRange} size="xs" />
        </Stack>

        {series.isError && <Alert color="red">{series.error.message}</Alert>}
        {offered.length === 0 ? (
          <Text c="dimmed" ta="center" py="xl">
            Every measurement is turned off. Choose the ones you track with the button above.
          </Text>
        ) : series.isSuccess && allPoints.length === 0 ? (
          <Text c="dimmed" ta="center" py="xl">
            No {metric.name.toLowerCase()} readings yet.
          </Text>
        ) : (
          <div style={{ opacity: series.isPlaceholderData ? 0.5 : 1 }}>
            <Stack>
              <MetricSummary
                metric={metric}
                points={allPoints}
                display={display}
                heightM={profile.data?.height_m ?? null}
              />
              <Card withBorder padding="sm">
                <Text fw={600}>{metric.name}</Text>
                {visible.length > 0 ? (
                  <MetricChart
                    points={visible}
                    display={display}
                    name={metric.name}
                    goal={goal?.target_value ?? undefined}
                  />
                ) : (
                  <Text size="sm" c="dimmed" py="md">
                    No readings in this period.
                  </Text>
                )}
              </Card>
              {visible.length > 0 && (
                <Card withBorder padding="sm">
                  <Text fw={600} mb={4}>
                    Readings
                  </Text>
                  <ReadingsTable
                    // A new metric or period starts again from the newest.
                    key={`${metric.key} ${range}`}
                    points={visible}
                    metric={metric}
                    weightUnit={units.mass}
                    onOpen={setEditing}
                  />
                </Card>
              )}
            </Stack>
          </div>
        )}
      </Stack>

      <AddReadingModal
        // A fresh form for the measurement on screen, so it's the one offered.
        key={metricKey}
        opened={adding}
        onClose={() => setAdding(false)}
        metrics={metrics.data.filter((m) => !m.archived && (shown(m.key) || m.key === metricKey))}
        initialMetric={metricKey}
        weightUnit={units.mass}
      />
      <BottomSheet opened={choosing} onClose={() => setChoosing(false)} title="Measurements you track">
        <MetricChoices />
      </BottomSheet>
      <EditReadingModal
        point={editing}
        metric={metric}
        weightUnit={units.mass}
        onClose={() => setEditing(null)}
      />
    </Container>
  );
}
