import { Anchor, Button, Card, Group, Skeleton, Stack, Text } from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import { Link, useNavigate } from "react-router";
import type { Activity } from "../../api/client";
import { useExercises, useWorkout } from "../../api/strength";
import { effortLabel } from "../../lib/effort";
import { describeSet } from "../../lib/sets";
import type { MassUnit } from "../../lib/units";
import { draftFromWorkout, saveDraft } from "../../lib/workoutDraft";

/** The sets logged with a workout, with a way to correct them. */
export function WorkoutSetsCard({ activity, profileUnit }: { activity: Activity; profileUnit: MassUnit }) {
  const navigate = useNavigate();
  const workout = useWorkout(activity.id);
  const exercises = useExercises();

  if (!workout.data || !exercises.data) return <Skeleton h={120} />;
  const byId = new Map(exercises.data.map((e) => [e.id, e]));

  function edit() {
    saveDraft(draftFromWorkout(workout.data!, exercises.data!, profileUnit));
    navigate("/workouts/session/edit");
  }

  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" mb={4}>
        <Text fw={600}>Sets</Text>
        <Button size="xs" variant="light" leftSection={<IconPencil size={14} />} onClick={edit}>
          {workout.data.sets.length ? "Edit sets" : "Add sets"}
        </Button>
      </Group>
      {workout.data.sets.length === 0 ? (
        <Text size="sm" c="dimmed">
          No sets logged.
        </Text>
      ) : (
        <Stack gap={2}>
          {workout.data.sets.map((set, index) => {
            const exercise = byId.get(set.exercise_id);
            return (
              <Text key={set.id} size="sm">
                {index + 1}.{" "}
                <Anchor component={Link} to={`/workouts/exercises/${set.exercise_id}`} inherit>
                  {set.exercise_name}
                </Anchor>
                {exercise && (
                  <Text span c="dimmed">
                    {" · "}
                    {describeSet(set, exercise)}
                    {set.rir !== null && ` · ${effortLabel(set.rir)}`}
                  </Text>
                )}
              </Text>
            );
          })}
        </Stack>
      )}
    </Card>
  );
}
