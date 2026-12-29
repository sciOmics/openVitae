import {
  Alert,
  Anchor,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useMemo } from "react";
import { Link } from "react-router";
import type { StrengthWeek } from "../api/client";
import { useStrengthTrends } from "../api/insights";
import { BackLink } from "../components/BackLink";
import { EChart, type ChartOption } from "../components/charts/EChart";
import { useChartTheme } from "../hooks/useChartTheme";
import { useUnits } from "../hooks/useUnits";
import { formatDayLabel } from "../lib/dates";
import { muscleLabel } from "../lib/exercises";
import { categoryName, describeRecord } from "../lib/strength";

function weekLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Sets per week, one bar each; the tooltip breaks them down by kind of exercise. */
function WeeklySetsChart({ weeks }: { weeks: StrengthWeek[] }) {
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
        minInterval: 1,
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
          const week = weeks[(params as { dataIndex: number }[])[0]?.dataIndex ?? 0];
          const parts = Object.entries(week.by_category)
            .sort((a, b) => b[1] - a[1])
            .map(
              ([key, sets]) =>
                `<div><b style="color:${theme.textPrimary}">${sets}</b> <span style="color:${theme.textSecondary}">${categoryName(key)}</span></div>`,
            );
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">Week of ${weekLabel(week.week_start)} · ${week.sessions} ${week.sessions === 1 ? "workout" : "workouts"}</div>` +
            `<b style="color:${theme.textPrimary}">${week.sets}</b> <span style="color:${theme.textSecondary}">sets</span>` +
            parts.join("")
          );
        },
      },
      series: [
        {
          name: "Sets",
          type: "bar",
          data: weeks.map((w) => w.sets),
          itemStyle: { color: theme.accent, borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 22,
        },
      ],
    }),
    [weeks, theme],
  );
  return <EChart option={option} height={180} label="Strength sets per week" />;
}

/** Sets per muscle this week and on average, the most trained first. */
function MuscleSets({ weeks, unmapped }: { weeks: StrengthWeek[]; unmapped: number }) {
  const thisWeek = weeks[weeks.length - 1];
  const rows = [...new Set(weeks.flatMap((w) => Object.keys(w.by_muscle)))]
    .map((muscle) => ({
      muscle,
      thisWeek: thisWeek?.by_muscle[muscle] ?? 0,
      average: weeks.reduce((sum, w) => sum + (w.by_muscle[muscle] ?? 0), 0) / weeks.length,
    }))
    .sort((a, b) => b.average - a.average || muscleLabel(a.muscle).localeCompare(muscleLabel(b.muscle)));
  const sets = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));
  return (
    <Card withBorder padding="sm">
      <Text fw={600}>Sets per muscle</Text>
      <Text size="xs" c="dimmed" mb={4}>
        A set counts once for its exercise's main muscles and half for those that help. For
        building muscle, about 10–20 sets a week per muscle is a common target.
      </Text>
      {rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          None of these weeks' exercises say what they train yet.
        </Text>
      ) : (
        <Table verticalSpacing={4} fz="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Muscle</Table.Th>
              <Table.Th ta="right">This week</Table.Th>
              <Table.Th ta="right">Weekly average</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.muscle}>
                <Table.Td>{muscleLabel(row.muscle)}</Table.Td>
                <Table.Td ta="right">{sets(row.thisWeek)}</Table.Td>
                <Table.Td ta="right">{row.average.toFixed(1)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      {unmapped > 0 && (
        <Text size="xs" c="dimmed" mt={4}>
          {unmapped} {unmapped === 1 ? "set comes" : "sets come"} from exercises that don't say
          what they train; set their muscles in the{" "}
          <Anchor component={Link} to="/workouts/exercises" inherit>
            exercise library
          </Anchor>
          .
        </Text>
      )}
    </Card>
  );
}

/** Strength over the last 12 weeks: consistency, sets by kind of exercise and by muscle, and
 * new bests. */
export function StrengthTrendsPage() {
  const trends = useStrengthTrends();
  const units = useUnits();

  if (trends.isError) return <Alert color="red">{trends.error.message}</Alert>;
  if (!trends.data || !units.ready) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const { weeks, records, weeks_in_a_row: inARow } = trends.data;
  const thisWeek = weeks[weeks.length - 1];
  const sessions = weeks.reduce((sum, w) => sum + w.sessions, 0);
  const categories = [...new Set(weeks.flatMap((w) => Object.keys(w.by_category)))].sort();
  const average = (key: string) =>
    weeks.reduce((sum, w) => sum + (w.by_category[key] ?? 0), 0) / weeks.length;

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/workouts" label="Workouts" />
        <Title order={2}>Strength trends</Title>
        <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="xs">
          <Paper withBorder radius="md" px="sm" py={6}>
            <Text size="xs" c="dimmed">
              Weeks in a row
            </Text>
            <Text fw={600} size="lg">
              {inARow}
            </Text>
          </Paper>
          <Paper withBorder radius="md" px="sm" py={6}>
            <Text size="xs" c="dimmed">
              Workouts a week
            </Text>
            <Text fw={600} size="lg">
              {(sessions / weeks.length).toFixed(1)}
            </Text>
            <Text size="xs" c="dimmed">
              over {weeks.length} weeks
            </Text>
          </Paper>
          {thisWeek && (
            <Paper withBorder radius="md" px="sm" py={6}>
              <Text size="xs" c="dimmed">
                Sets this week
              </Text>
              <Text fw={600} size="lg">
                {thisWeek.sets}
              </Text>
            </Paper>
          )}
        </SimpleGrid>

        {sessions === 0 ? (
          <Text c="dimmed" ta="center" py="xl">
            No strength workouts logged in the last 12 weeks.
          </Text>
        ) : (
          <>
            <Card withBorder padding="sm">
              <Text fw={600} mb={4}>
                Sets per week
              </Text>
              <WeeklySetsChart weeks={weeks} />
              <Table mt="xs" verticalSpacing={4} fz="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Kind</Table.Th>
                    <Table.Th ta="right">This week</Table.Th>
                    <Table.Th ta="right">Weekly average</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {categories.map((key) => (
                    <Table.Tr key={key}>
                      <Table.Td>{categoryName(key)}</Table.Td>
                      <Table.Td ta="right">{thisWeek?.by_category[key] ?? 0}</Table.Td>
                      <Table.Td ta="right">{average(key).toFixed(1)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Card>

            <MuscleSets weeks={weeks} unmapped={trends.data.unmapped_sets} />

            <Card withBorder padding="sm">
              <Text fw={600} mb={4}>
                New bests
              </Text>
              {records.length === 0 ? (
                <Text size="sm" c="dimmed">
                  None in these 12 weeks yet.
                </Text>
              ) : (
                <Stack gap={6}>
                  {records.slice(0, 15).map((record) => (
                    <Group
                      key={`${record.exercise_id}-${record.kind}-${record.date}`}
                      justify="space-between"
                      wrap="nowrap"
                      align="flex-start"
                    >
                      <div style={{ minWidth: 0 }}>
                        <Anchor component={Link} to={`/workouts/exercises/${record.exercise_id}`} size="sm">
                          {record.exercise}
                        </Anchor>
                        <Text size="xs" c="dimmed">
                          {describeRecord(record, units.lifting)}
                        </Text>
                      </div>
                      <Anchor
                        component={Link}
                        to={`/activities/${record.activity_id}`}
                        size="xs"
                        c="dimmed"
                        style={{ flexShrink: 0 }}
                      >
                        {formatDayLabel(record.date)}
                      </Anchor>
                    </Group>
                  ))}
                </Stack>
              )}
            </Card>
          </>
        )}
        <Text size="xs" c="dimmed">
          Kinds of exercise come from the exercise library (push, pull, legs, core…); change an
          exercise's kind there.
        </Text>
      </Stack>
    </Container>
  );
}
