import {
  Alert,
  Anchor,
  Badge,
  Button,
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
import { IconPencil } from "@tabler/icons-react";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { ApiError, type SymptomContext } from "../api/client";
import { useSymptomContext } from "../api/insights";
import { useSymptoms } from "../api/symptoms";
import { BackLink } from "../components/BackLink";
import { RunningAroundChart } from "../components/symptoms/RunningAroundChart";
import { SymptomFormModal } from "../components/symptoms/SymptomFormModal";
import { useUnits } from "../hooks/useUnits";
import { formatDayLabel, todayIso, weekStartOf } from "../lib/dates";
import { describeLoadRatio, type Tone } from "../lib/insights";
import { compareWithUsual } from "../lib/report";
import { symptomName, symptomSpan } from "../lib/symptoms";
import { formatDistance, type DistanceUnit } from "../lib/units";

const TONE_COLORS: Record<Tone, string | undefined> = {
  good: "teal",
  neutral: "dimmed",
  warning: "orange",
};

const TERRAINS: Record<string, string> = {
  road: "road",
  gravel: "gravel",
  trail: "trail",
  track: "track",
  treadmill: "treadmill",
  mixed: "mixed terrain",
  unknown: "terrain not given",
};

function Tile({ label, value, note }: { label: string; value: string; note?: { text: string; tone: Tone } | null }) {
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

function terrainText(terrain: Record<string, number>, unit: DistanceUnit): string | null {
  const parts = Object.entries(terrain)
    .sort((a, b) => b[1] - a[1])
    .map(([key, metres]) => `${formatDistance(metres, unit, 1)} ${TERRAINS[key] ?? key}`);
  return parts.length ? parts.join(", ") : null;
}

function Before({ context, unit }: { context: SymptomContext; unit: DistanceUnit }) {
  const { before, usual } = context;
  const distance = (metres: number) => formatDistance(metres, unit, 1);
  const ratio = describeLoadRatio(context.load_ratio);
  const terrainNow = terrainText(before.terrain, unit);
  const terrainUsual = usual ? terrainText(usual.terrain, unit) : null;
  return (
    <Card withBorder>
      <Stack gap="sm">
        <div>
          <Text fw={600}>The two weeks before it started</Text>
          <Text size="xs" c="dimmed">
            Per week, against the eight weeks before those
          </Text>
        </div>
        <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="xs">
          <Tile
            label="Running a week"
            value={distance(before.run_distance_m)}
            note={compareWithUsual(before.run_distance_m, usual?.run_distance_m, "none", distance)}
          />
          <Tile
            label="Load a week"
            value={Math.round(before.load).toLocaleString()}
            note={compareWithUsual(before.load, usual?.load, "none", (v) => Math.round(v).toLocaleString())}
          />
          {before.longest_run_m != null && (
            <Tile
              label="Longest run"
              value={distance(before.longest_run_m)}
              note={
                usual?.longest_run_m
                  ? { text: `usually up to ${distance(usual.longest_run_m)}`, tone: "neutral" }
                  : null
              }
            />
          )}
          {context.load_ratio != null && ratio && (
            <Tile
              label="Load ratio that day"
              value={context.load_ratio.toFixed(2)}
              note={{ text: ratio.label, tone: ratio.tone }}
            />
          )}
        </SimpleGrid>
        {terrainNow && (
          <Text size="sm">
            Terrain: {terrainNow} a week
            {terrainUsual && (
              <Text span c="dimmed">
                {" "}
                (before that: {terrainUsual})
              </Text>
            )}
          </Text>
        )}
        {context.gear.length > 0 && (
          <Stack gap={2}>
            <Text size="sm" fw={600}>
              Shoes
            </Text>
            {context.gear.map((gear) => (
              <Text key={gear.gear_id} size="sm">
                {gear.name}: {gear.runs} {gear.runs === 1 ? "run" : "runs"},{" "}
                {distance(gear.distance_m)}
                <Text span c={gear.retire_at_m && gear.total_distance_m > gear.retire_at_m ? "orange" : "dimmed"}>
                  {" "}
                  · {distance(gear.total_distance_m)} in all
                  {gear.retire_at_m && gear.total_distance_m > gear.retire_at_m
                    ? `, past its ${distance(gear.retire_at_m)}`
                    : ""}
                </Text>
              </Text>
            ))}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

/** One symptom, and what came before it: for questions like "was it the mileage or the shoes?". */
export function SymptomPage() {
  const { symptomId } = useParams();
  const context = useSymptomContext(symptomId!);
  const symptoms = useSymptoms();
  const units = useUnits();
  const [editing, setEditing] = useState(false);

  if (context.error instanceof ApiError && context.error.status === 404) {
    return <Navigate to="/symptoms" replace />;
  }
  if (context.isError) return <Alert color="red">{context.error.message}</Alert>;
  if (!context.data || !units.ready) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const { symptom, activity } = context.data;
  const areas = [...new Set((symptoms.data ?? []).map((s) => s.body_area).filter((a): a is string => Boolean(a)))];
  const from = weekStartOf(symptom.started_on, units.weekStart);
  const until = weekStartOf(symptom.resolved_on ?? todayIso(), units.weekStart);

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/symptoms" label="Symptoms" />
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Stack gap={4} style={{ minWidth: 0 }}>
            <Title order={2}>{symptomName(symptom)}</Title>
            <Group gap="xs">
              <Text size="sm" c="dimmed">
                {formatDayLabel(symptom.started_on)}
                {symptom.resolved_on && ` – ${formatDayLabel(symptom.resolved_on)}`}
                {` · ${symptomSpan(symptom)}`}
              </Text>
              {symptom.severity != null && (
                <Badge
                  variant="light"
                  color={symptom.severity >= 7 ? "red" : symptom.severity >= 4 ? "orange" : "gray"}
                >
                  {symptom.severity} of 10
                </Badge>
              )}
            </Group>
          </Stack>
          <Button
            variant="default"
            leftSection={<IconPencil size={16} />}
            onClick={() => setEditing(true)}
            style={{ flexShrink: 0 }}
          >
            Edit
          </Button>
        </Group>
        {activity && (
          <Text size="sm">
            From{" "}
            <Anchor component={Link} to={`/activities/${activity.id}`} inherit>
              {activity.title || activity.type} on {formatDayLabel(activity.date)}
            </Anchor>
          </Text>
        )}
        {symptom.notes && (
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {symptom.notes}
          </Text>
        )}
        <Before context={context.data} unit={units.distance} />
        {context.data.weeks.some((w) => w.run_distance_m > 0) && (
          <Card withBorder padding="sm">
            <Text fw={600} mb={4}>
              Running around it
            </Text>
            <RunningAroundChart weeks={context.data.weeks} from={from} until={until} unit={units.distance} />
          </Card>
        )}
        <Text size="xs" c="dimmed">
          These are patterns, not causes: a jump in distance or load, new terrain or worn shoes
          before a symptom are worth a look, and worth asking a professional about if it goes on.
        </Text>
      </Stack>
      <SymptomFormModal opened={editing} symptom={symptom} areas={areas} onClose={() => setEditing(false)} />
    </Container>
  );
}
