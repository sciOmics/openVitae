import {
  Alert,
  Button,
  Checkbox,
  Group,
  List,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { useActivityTypes, useCreateActivity } from "../../api/activities";
import type { LogProposal } from "../../api/client";
import { useReadNote } from "../../api/coach";
import { useCreateMeasurements, useMetrics } from "../../api/measurements";
import { useExercises, useSaveWorkout } from "../../api/strength";
import { useUnits } from "../../hooks/useUnits";
import { todayIso } from "../../lib/dates";
import { formatMetric, metricDisplay } from "../../lib/metrics";
import { describeActivity, describeGroup, groupSets, workoutToSave } from "../../lib/noteLog";
import { formatDistance } from "../../lib/units";

/** What the proposal shows, and what of it is kept. */
function Proposal({
  proposal,
  onBack,
  onSaved,
}: {
  proposal: LogProposal;
  onBack: () => void;
  onSaved: () => void;
}) {
  const units = useUnits();
  const types = useActivityTypes();
  const exercises = useExercises();
  useMetrics(); // the metrics' units and precision, for showing values
  const saveWorkout = useSaveWorkout();
  const createActivity = useCreateActivity();
  const createMeasurements = useCreateMeasurements();
  const [date, setDate] = useState(proposal.date);
  const [keepWorkout, setKeepWorkout] = useState(true);
  const [keptActivities, setKeptActivities] = useState(proposal.activities.map(() => true));
  const [keptMeasurements, setKeptMeasurements] = useState(proposal.measurements.map(() => true));
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ids made once, so saving again after a failure part-way doesn't log anything twice.
  const [ids] = useState(() => ({
    workout: crypto.randomUUID(),
    activities: proposal.activities.map(() => crypto.randomUUID()),
    measurements: proposal.measurements.map(() => crypto.randomUUID()),
  }));

  const groups = proposal.workout ? groupSets(proposal.workout.sets) : [];
  const workout = keepWorkout ? workoutToSave(proposal, picked, date, ids.workout) : null;
  const unresolved = keepWorkout && proposal.workout !== null && workout === null;
  const nothing =
    !(keepWorkout && proposal.workout) && !keptActivities.some(Boolean) && !keptMeasurements.some(Boolean);
  const typeName = (key: string) => types.data?.find((t) => t.key === key)?.name ?? key;
  const options = (exercises.data ?? [])
    .filter((e) => !e.archived)
    .map((e) => ({ value: e.id, label: e.name }));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      if (workout) await saveWorkout.mutateAsync(workout);
      for (const [i, activity] of proposal.activities.entries()) {
        if (keptActivities[i]) {
          await createActivity.mutateAsync({ ...activity, id: ids.activities[i], date, extra: {} });
        }
      }
      const readings = proposal.measurements
        .map((m, i) => ({ id: ids.measurements[i], metric: m.metric, value: m.value, date }))
        .filter((_, i) => keptMeasurements[i]);
      if (readings.length) await createMeasurements.mutateAsync(readings);
      notifications.show({ message: "Logged" });
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack>
      <TextInput label="Day" type="date" value={date} onChange={(e) => setDate(e.currentTarget.value || date)} />
      {proposal.workout && (
        <Stack gap={6}>
          <Checkbox
            label={proposal.workout.title ? `Workout: ${proposal.workout.title}` : "Workout"}
            checked={keepWorkout}
            onChange={(e) => setKeepWorkout(e.currentTarget.checked)}
          />
          {groups.map((group) =>
            group.set.exercise_id ? (
              <Text key={group.first} size="sm" ml={34}>
                {group.set.exercise}: {describeGroup(group)}
              </Text>
            ) : (
              <Select
                key={group.first}
                ml={34}
                label={`${group.set.exercise}: ${describeGroup(group)}`}
                placeholder="Pick the exercise"
                data={options}
                searchable
                value={picked[group.first] ?? null}
                onChange={(value) => setPicked((p) => ({ ...p, [group.first]: value ?? "" }))}
                disabled={!keepWorkout}
              />
            ),
          )}
        </Stack>
      )}
      {proposal.activities.map((activity, i) => (
        <Checkbox
          key={`activity-${i}`}
          label={describeActivity(activity, typeName(activity.type), (m) => formatDistance(m, units.distance, 1))}
          checked={keptActivities[i]}
          onChange={(e) => {
            const checked = e.currentTarget.checked;
            setKeptActivities((kept) => kept.map((k, j) => (j === i ? checked : k)));
          }}
        />
      ))}
      {proposal.measurements.map((measurement, i) => (
        <Checkbox
          key={`measurement-${i}`}
          label={`${measurement.name}: ${formatMetric(measurement.value, metricDisplay(measurement.metric, units.mass))}`}
          checked={keptMeasurements[i]}
          onChange={(e) => {
            const checked = e.currentTarget.checked;
            setKeptMeasurements((kept) => kept.map((k, j) => (j === i ? checked : k)));
          }}
        />
      ))}
      {!proposal.workout && proposal.activities.length === 0 && proposal.measurements.length === 0 && (
        <Text size="sm" c="dimmed">
          Nothing in the note could be logged.
        </Text>
      )}
      {proposal.notes.length > 0 && (
        <Alert color="yellow" title="Worth a look">
          <List size="sm">
            {proposal.notes.map((note) => (
              <List.Item key={note}>{note}</List.Item>
            ))}
          </List>
        </Alert>
      )}
      {error && <Alert color="red">{error}</Alert>}
      <Group>
        <Button onClick={save} loading={saving} disabled={nothing || unresolved}>
          Save
        </Button>
        <Button variant="default" onClick={onBack} disabled={saving}>
          Change the note
        </Button>
      </Group>
      {unresolved && (
        <Text size="xs" c="dimmed">
          Pick the exercises the coach didn't find, or untick the workout.
        </Text>
      )}
    </Stack>
  );
}

/** Log from a note: the coach's model reads it, you check what it found, then it's saved. */
export function NoteLogModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const read = useReadNote();
  const [text, setText] = useState("");
  const [date, setDate] = useState(todayIso());
  const proposal = read.data;

  function close() {
    read.reset();
    setText("");
    onClose();
  }

  return (
    <Modal opened={opened} onClose={close} title="Log from a note" size="lg">
      {proposal ? (
        <Proposal key={JSON.stringify(proposal)} proposal={proposal} onBack={() => read.reset()} onSaved={close} />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) read.mutate({ text: text.trim(), date });
          }}
        >
          <Stack>
            <Textarea
              label="What did you do?"
              placeholder="Bench 3x8 @ 135, pull-ups 3x10, then 20 min easy on the bike. Weighed 162.4."
              autosize
              minRows={3}
              maxRows={8}
              data-autofocus
              value={text}
              onChange={(e) => setText(e.currentTarget.value)}
            />
            <TextInput
              label="Day"
              description="The note's day, unless it says otherwise"
              type="date"
              value={date}
              onChange={(e) => setDate(e.currentTarget.value || date)}
            />
            {read.error && <Alert color="red">{read.error.message}</Alert>}
            <Text size="xs" c="dimmed">
              The note goes to the coach's model to be read. Nothing is saved until you check it.
            </Text>
            <Group>
              <Button type="submit" loading={read.isPending} disabled={!text.trim()}>
                Read it
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
