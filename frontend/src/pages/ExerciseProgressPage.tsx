import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Container,
  Divider,
  Group,
  Loader,
  SegmentedControl,
  SimpleGrid,
  Skeleton,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import { lazy, Suspense, useState } from "react";
import { Link, useParams } from "react-router";
import type { PersonalRecord, SessionSummary } from "../api/client";
import { useExerciseProgress, useExercises } from "../api/strength";
import { BackLink } from "../components/BackLink";
import { ExerciseFormModal } from "../components/strength/ExerciseFormModal";
import { useUnits } from "../hooks/useUnits";
import { formatDayLabel } from "../lib/dates";
import { effortText } from "../lib/effort";
import { progressMetric, progressUnit, type ProgressMetric } from "../lib/progress";
import { formatDuration, kgToUnit, roundTo, type MassUnit } from "../lib/units";

// Loaded on first visit: it carries the charting library.
const ProgressChart = lazy(() =>
  import("../components/strength/ProgressChart").then((m) => ({ default: m.ProgressChart })),
);

function weight(kg: number, unit: MassUnit, each: boolean): string {
  return `${roundTo(kgToUnit(kg, unit), 1)} ${unit}${each ? " each" : ""}`;
}


/** A session's hardest set's rating, however it was made. */
const hardestOf = (session: { hardest_rir: number | null; hardest_rpe: number | null; hardest_feel: "easy" | "moderate" | "hard" | null }) => ({
  rir: session.hardest_rir,
  rpe: session.hardest_rpe,
  feel: session.hardest_feel,
});

/** "60 lb each × 8", "12 reps", "0:45": a session's best set in words. */
function bestSet(session: SessionSummary, metric: ProgressMetric, unit: MassUnit, each: boolean): string {
  if (metric === "weight" && session.top_load_kg !== null) {
    return `${weight(session.top_load_kg, unit, each)} × ${session.top_reps}`;
  }
  if (session.max_duration_s !== null) return formatDuration(session.max_duration_s);
  if (session.max_distance_m !== null) return `${session.max_distance_m} m`;
  if (session.max_reps !== null) return `${session.max_reps} reps`;
  return "–";
}

function RecordTile({ label, value, record }: { label: string; value: string; record: PersonalRecord }) {
  return (
    <Card withBorder padding="sm">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={700} size="lg" style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </Text>
      <Anchor component={Link} to={`/activities/${record.activity_id}`} size="xs">
        {formatDayLabel(record.date)}
      </Anchor>
    </Card>
  );
}

/** One exercise over time: its records, a chart, and every workout that included it. */
export function ExerciseProgressPage() {
  const { exerciseId } = useParams();
  const units = useUnits();
  const progress = useExerciseProgress(exerciseId);
  const exercises = useExercises();
  const [view, setView] = useState("chart");
  const [editing, setEditing] = useState(false);

  if (progress.isError) return <Alert color="red">{progress.error.message}</Alert>;
  if (!progress.data || !exercises.data) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  // The library has the latest name and settings, e.g. right after an edit.
  const exercise = exercises.data.find((e) => e.id === exerciseId) ?? progress.data.exercise;
  const { sessions, best_e1rm, heaviest, most_reps, longest_hold } = progress.data;
  const metric = progressMetric(exercise);
  const unit = progressUnit(progress.data, units.lifting);
  const each = exercise.implements > 1;
  const records = [
    best_e1rm && { label: "Estimated 1RM", value: weight(best_e1rm.value, unit, each), record: best_e1rm },
    heaviest && {
      label: "Heaviest set",
      value: `${weight(heaviest.value, unit, each)} × ${heaviest.reps}`,
      record: heaviest,
    },
    !heaviest && most_reps && { label: "Most reps", value: String(most_reps.value), record: most_reps },
    longest_hold && { label: "Longest hold", value: formatDuration(longest_hold.value), record: longest_hold },
  ].filter((r): r is { label: string; value: string; record: PersonalRecord } => Boolean(r));

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/workouts/exercises" label="Exercise library" />
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Title order={2}>{exercise.name}</Title>
          <Button
            variant="default"
            leftSection={<IconPencil size={16} />}
            onClick={() => setEditing(true)}
            style={{ flexShrink: 0 }}
          >
            Edit
          </Button>
        </Group>

        {sessions.length === 0 ? (
          <Text c="dimmed">Not done yet. Its sets show up here once a workout includes it.</Text>
        ) : (
          <>
            {records.length > 0 && (
              <SimpleGrid cols={2}>
                {records.map((r) => (
                  <RecordTile key={r.label} {...r} />
                ))}
              </SimpleGrid>
            )}
            <Card withBorder padding="sm">
              <Group justify="space-between" mb="xs">
                <Text fw={600}>Progress</Text>
                <SegmentedControl
                  size="xs"
                  value={view}
                  onChange={setView}
                  data={[
                    { value: "chart", label: "Chart" },
                    { value: "table", label: "Table" },
                  ]}
                />
              </Group>
              {view === "chart" ? (
                <Suspense fallback={<Skeleton h={244} />}>
                  <ProgressChart sessions={sessions} metric={metric} unit={unit} name={exercise.name} />
                </Suspense>
              ) : (
                <Table verticalSpacing="xs" style={{ fontVariantNumeric: "tabular-nums" }}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Date</Table.Th>
                      <Table.Th ta="right">Best set</Table.Th>
                      {metric === "weight" && <Table.Th ta="right">Est. 1RM</Table.Th>}
                      <Table.Th ta="right">Sets</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {[...sessions].reverse().map((session) => (
                      <Table.Tr key={session.activity_id}>
                        <Table.Td>{formatDayLabel(session.date)}</Table.Td>
                        <Table.Td ta="right">{bestSet(session, metric, unit, each)}</Table.Td>
                        {metric === "weight" && (
                          <Table.Td ta="right">
                            {session.e1rm_kg !== null ? weight(session.e1rm_kg, unit, false) : "–"}
                          </Table.Td>
                        )}
                        <Table.Td ta="right">{session.sets}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              )}
            </Card>
            <Card withBorder padding="sm">
              <Text fw={600} mb={4}>
                Workouts
              </Text>
              {[...sessions].reverse().map((session, index) => (
                <div key={session.activity_id}>
                  {index > 0 && <Divider />}
                  <UnstyledButton component={Link} to={`/activities/${session.activity_id}`} display="block" py={8}>
                    <Group justify="space-between" wrap="nowrap">
                      <Stack gap={0} style={{ minWidth: 0 }}>
                        <Text size="sm" fw={500} truncate>
                          {session.title || formatDayLabel(session.date)}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {[
                            session.title && formatDayLabel(session.date),
                            `${session.sets} ${session.sets === 1 ? "set" : "sets"}`,
                            session.levels.length > 0 && session.levels.join(", "),
                            effortText(hardestOf(session)) && `hardest: ${effortText(hardestOf(session))}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                      </Stack>
                      <Text size="sm" style={{ flexShrink: 0 }}>
                        {bestSet(session, metric, unit, each)}
                      </Text>
                    </Group>
                  </UnstyledButton>
                </div>
              ))}
            </Card>
          </>
        )}
      </Stack>
      <ExerciseFormModal
        opened={editing}
        exercise={exercise}
        profileUnit={units.lifting}
        onClose={() => setEditing(false)}
      />
    </Container>
  );
}
