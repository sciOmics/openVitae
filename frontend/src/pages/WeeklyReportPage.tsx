import {
  ActionIcon,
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
  Text,
  Title,
} from "@mantine/core";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import type { WeekNumber, WeekReport } from "../api/client";
import { useWeekReport } from "../api/insights";
import { useUnits } from "../hooks/useUnits";
import { CATEGORY_LABELS, type Category } from "../lib/activityTypes";
import { addDays, formatDayLabel, formatWeekLabel, todayIso, weekStartOf } from "../lib/dates";
import type { Tone } from "../lib/insights";
import { formatMetric, metricDisplay } from "../lib/metrics";
import { compareWithUsual } from "../lib/report";
import {
  formatDistance,
  formatDuration,
  formatHoursMinutes,
  formatMass,
  type MassUnit,
} from "../lib/units";

const TONE_COLORS: Record<Tone, string | undefined> = {
  good: "teal",
  neutral: "dimmed",
  warning: "orange",
};

function Tile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: { text: string; tone: Tone } | null;
}) {
  return (
    <Paper withBorder radius="md" px="sm" py={6}>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600} size="lg" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </Text>
      {note && (
        <Text size="xs" c={TONE_COLORS[note.tone]}>
          {note.text}
        </Text>
      )}
    </Paper>
  );
}

function Training({ report, unit }: { report: WeekReport; unit: "km" | "mi" }) {
  const distance = (metres: number) => formatDistance(metres, unit, 1);
  const load = (value: number) => Math.round(value).toLocaleString();
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Text fw={600}>Training</Text>
        <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="xs">
          <Tile label="Sessions" value={String(report.sessions)} />
          <Tile label="Time" value={formatHoursMinutes(report.duration_s)} />
          <Tile
            label="Running"
            value={distance(report.run_distance_m)}
            note={compareWithUsual(
              report.run_distance_m,
              report.run_distance_before_m,
              "none",
              distance,
            )}
          />
          <Tile
            label="Load"
            value={load(report.load)}
            note={compareWithUsual(report.load, report.load_before, "none", load)}
          />
          {report.planned > 0 && (
            <Tile label="Plan" value={`${report.planned_done} of ${report.planned} done`} />
          )}
          {report.longest_run_m != null && (
            <Tile label="Longest run" value={distance(report.longest_run_m)} />
          )}
        </SimpleGrid>
        {report.by_category.length > 0 && (
          <Stack gap={2}>
            {report.by_category.map((c) => (
              <Group key={c.category} justify="space-between">
                <Text size="sm">{CATEGORY_LABELS[c.category as Category] ?? c.category}</Text>
                <Text size="sm" c="dimmed" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {c.sessions} {c.sessions === 1 ? "session" : "sessions"} ·{" "}
                  {formatHoursMinutes(c.duration_s)}
                </Text>
              </Group>
            ))}
          </Stack>
        )}
        {report.records.length > 0 && (
          <Stack gap={2}>
            <Text size="sm" fw={600}>
              New records
            </Text>
            {report.records.map((record) => (
              <Text key={`${record.activity_id}-${record.distance_m}`} size="sm">
                {record.label}: {formatDuration(record.seconds)},{" "}
                <Anchor component={Link} to={`/activities/${record.activity_id}`} inherit>
                  {formatDayLabel(record.date)}
                </Anchor>
              </Text>
            ))}
          </Stack>
        )}
        {report.estimated > 0 && (
          <Text size="xs" c="dimmed">
            {report.estimated} {report.estimated === 1 ? "session has" : "sessions have"} no effort, so
            {report.estimated === 1 ? " its load is" : " their loads are"} estimated from heart rate.
          </Text>
        )}
        {report.unrated > 0 && (
          <Text size="xs" c="dimmed">
            {report.unrated} {report.unrated === 1 ? "session has" : "sessions have"} no effort or heart rate,
            so {report.unrated === 1 ? "it isn't" : "they aren't"} in the load.
          </Text>
        )}
      </Stack>
    </Card>
  );
}

function numberTile(number: WeekNumber, weightUnit: MassUnit) {
  const display = metricDisplay(number.metric, weightUnit);
  const format = (value: number) => formatMetric(value, display);
  return (
    <Tile
      key={number.metric}
      label={number.name}
      value={number.this_week != null ? format(number.this_week) : "–"}
      note={compareWithUsual(number.this_week, number.before, number.better, format)}
    />
  );
}

function BodyAndRecovery({ report, weightUnit }: { report: WeekReport; weightUnit: MassUnit }) {
  const numbers = report.numbers.filter((n) => n.this_week != null || n.before != null);
  const change = report.body_weight_change_kg;
  if (numbers.length === 0 && change == null) return null;
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Text fw={600}>Body and recovery</Text>
        <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="xs">
          {change != null && (
            <Tile
              label="Weight trend"
              value={`${change > 0 ? "+" : change < 0 ? "−" : ""}${formatMass(Math.abs(change), weightUnit)}`}
            />
          )}
          {numbers.map((n) => numberTile(n, weightUnit))}
        </SimpleGrid>
        <Text size="xs" c="dimmed">
          Daily averages for the week, against the four weeks before.
        </Text>
      </Stack>
    </Card>
  );
}

function Symptoms({ report }: { report: WeekReport }) {
  return (
    <Card withBorder>
      <Stack gap={4}>
        <Text fw={600}>Symptoms</Text>
        {report.symptoms.length === 0 ? (
          <Text size="sm" c="dimmed">
            None this week.
          </Text>
        ) : (
          report.symptoms.map((s) => (
            <Text key={s.id} size="sm">
              {[s.body_area, s.kind].filter(Boolean).join(" ")}
              {s.severity != null ? ` · ${s.severity} of 10` : ""}
              <Text span size="sm" c="dimmed">
                {" "}
                · since {formatDayLabel(s.started_on)}
                {s.resolved_on ? `, over by ${formatDayLabel(s.resolved_on)}` : ", ongoing"}
              </Text>
            </Text>
          ))
        )}
      </Stack>
    </Card>
  );
}

/** One week in one place: training, body and recovery, and symptoms, against the usual. */
export function WeeklyReportPage() {
  const units = useUnits();
  const [picked, setDay] = useState<string | null>(null);
  // On a week's first day there's nothing yet to show for it: last week is the one to read.
  const today = todayIso();
  const day = picked ?? (weekStartOf(today, units.weekStart) === today ? addDays(today, -1) : today);
  const report = useWeekReport(day);
  const thisWeek = weekStartOf(today, units.weekStart);
  const start = report.data?.start ?? weekStartOf(day, units.weekStart);

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>Weekly report</Title>
        <Group justify="space-between">
          <ActionIcon
            variant="default"
            aria-label="Week before"
            onClick={() => setDay(addDays(start, -7))}
          >
            <IconChevronLeft size={18} />
          </ActionIcon>
          <Text fw={600}>{formatWeekLabel(start, units.weekStart)}</Text>
          <ActionIcon
            variant="default"
            aria-label="Week after"
            disabled={start >= thisWeek}
            onClick={() => setDay(addDays(start, 7))}
          >
            <IconChevronRight size={18} />
          </ActionIcon>
        </Group>
        {report.isError && <Alert color="red">{report.error.message}</Alert>}
        {!report.data || !units.ready ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : (
          <Stack style={{ opacity: report.isPlaceholderData ? 0.5 : 1 }}>
            <Training report={report.data} unit={units.distance} />
            <BodyAndRecovery report={report.data} weightUnit={units.mass} />
            <Symptoms report={report.data} />
          </Stack>
        )}
      </Stack>
    </Container>
  );
}
