import { Alert, Button, Group, List, Modal, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { CoachWorkout } from "../../api/client";
import { useDraftWorkout } from "../../api/coach";
import { useSaveTemplate } from "../../api/strength";
import { useUnits } from "../../hooks/useUnits";
import { describeSet } from "../../lib/sets";
import { draftFromCoach, saveDraft } from "../../lib/workoutDraft";

type Item = CoachWorkout["items"][number];

/** The draft's lines run together by exercise: "Bench press", "3 sets of 10 × 50 lb each". */
function runs(items: Item[]): { item: Item; count: number; note: string | null }[] {
  const out: { item: Item; count: number; note: string | null }[] = [];
  for (const item of items) {
    const last = out[out.length - 1];
    const same = last && last.item.exercise.id === item.exercise.id && describeSet(last.item, last.item.exercise) === describeSet(item, item.exercise);
    if (same) last.count += 1;
    else out.push({ item, count: 1, note: item.notes });
  }
  return out;
}

/** The drafted workout, to name and then start now or keep as a template. */
function Draft({
  workout,
  canStart,
  onBack,
  onDone,
}: {
  workout: CoachWorkout;
  canStart: boolean;
  onBack: () => void;
  onDone: () => void;
}) {
  const units = useUnits();
  const navigate = useNavigate();
  const save = useSaveTemplate();
  const [name, setName] = useState(workout.name);
  const named = { ...workout, name: name.trim() || workout.name };

  function start() {
    saveDraft(draftFromCoach(named, units.lifting));
    onDone();
    navigate("/workouts/session");
  }

  function keep() {
    save.mutate(
      {
        body: {
          name: named.name,
          activity_type: named.activity_type,
          notes: named.summary,
          archived: false,
          items: named.items.map((item) => ({
            exercise_id: item.exercise.id,
            reps: item.reps,
            duration_s: item.duration_s,
            distance_m: item.distance_m,
            load_kg: item.load_kg,
            load_unit: item.load_unit,
            implements: item.implements,
            level: item.level,
            notes: item.notes,
          })),
        },
      },
      {
        onSuccess: (template) => {
          notifications.show({ message: `${template.name} saved` });
          onDone();
        },
      },
    );
  }

  return (
    <Stack>
      {workout.summary && <Text size="sm">{workout.summary}</Text>}
      <TextInput label="Name" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={100} />
      {workout.items.length === 0 ? (
        <Text size="sm" c="dimmed">
          The coach didn't propose any exercises.
        </Text>
      ) : (
        <List size="sm" spacing={6} aria-label="Exercises">
          {runs(workout.items).map(({ item, count, note }, i) => (
            <List.Item key={i}>
              <Text span size="sm" fw={500}>
                {item.exercise.name}
              </Text>
              {" · "}
              {count === 1 ? "1 set" : `${count} sets`}
              {describeSet(item, item.exercise) && ` of ${describeSet(item, item.exercise)}`}
              {note && (
                <Text size="xs" c="dimmed">
                  {note}
                </Text>
              )}
            </List.Item>
          ))}
        </List>
      )}
      {workout.notes.length > 0 && (
        <Alert color="yellow" title="Worth a look">
          <List size="sm">
            {workout.notes.map((note) => (
              <List.Item key={note}>{note}</List.Item>
            ))}
          </List>
        </Alert>
      )}
      {save.error && <Alert color="red">{save.error.message}</Alert>}
      {!canStart && (
        <Text size="xs" c="dimmed">
          A workout is under way: finish or cancel it to start this one, or save this as a template.
        </Text>
      )}
      <Group>
        <Button onClick={start} disabled={!canStart || workout.items.length === 0 || save.isPending}>
          Start now
        </Button>
        <Button variant="default" onClick={keep} loading={save.isPending} disabled={workout.items.length === 0}>
          Save as template
        </Button>
        <Button variant="subtle" onClick={onBack} disabled={save.isPending}>
          Change the request
        </Button>
      </Group>
    </Stack>
  );
}

/** Ask the coach for a workout, then start it or keep it as a template. */
export function DraftWorkoutModal({
  opened,
  canStart,
  onClose,
}: {
  opened: boolean;
  canStart: boolean;
  onClose: () => void;
}) {
  const draft = useDraftWorkout();
  const [request, setRequest] = useState("");

  function close() {
    draft.reset();
    onClose();
  }

  return (
    <Modal opened={opened} onClose={close} title="A workout from the coach" size="lg">
      {draft.data ? (
        <Draft
          key={JSON.stringify(draft.data)}
          workout={draft.data}
          canStart={canStart}
          onBack={() => draft.reset()}
          onDone={close}
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (request.trim()) draft.mutate({ request: request.trim() });
          }}
        >
          <Stack>
            <Textarea
              label="What kind of workout?"
              placeholder="45 minutes of upper body with dumbbells, or a stretching routine for tight hips."
              autosize
              minRows={3}
              maxRows={8}
              data-autofocus
              value={request}
              onChange={(e) => setRequest(e.currentTarget.value)}
            />
            {draft.error && <Alert color="red">{draft.error.message}</Alert>}
            <Text size="xs" c="dimmed">
              Your exercise library and the last six weeks of strength sets go to the coach's model.
              Nothing is saved until you start it or save it as a template.
            </Text>
            <Group>
              <Button type="submit" loading={draft.isPending} disabled={!request.trim()}>
                Draft it
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
