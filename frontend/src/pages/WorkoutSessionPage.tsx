import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Container,
  Group,
  Menu,
  Progress,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconCopy, IconDots, IconPlus, IconTrash } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { ApiError } from "../api/client";
import { useReplaceSets, useSaveWorkout } from "../api/strength";
import { RpePicker } from "../components/activities/RpePicker";
import { ExercisePicker } from "../components/strength/ExercisePicker";
import { FollowAlong } from "../components/strength/FollowAlong";
import { RestTimer } from "../components/strength/RestTimer";
import { SetFields } from "../components/strength/SetFields";
import { useUnits } from "../hooks/useUnits";
import { restEndsAt } from "../lib/rest";
import { hasCount } from "../lib/sets";
import { formatDuration } from "../lib/units";
import {
  blankSet,
  clearDraft,
  clearSavedDraft,
  draftView,
  loadDraft,
  saveDraft,
  setsPayload,
  workoutPayload,
  type DraftSet,
  type WorkoutDraft,
} from "../lib/workoutDraft";

/** Words for a failed save: offline is normal at a gym, and nothing is lost. */
function saveErrorMessage(error: Error): string {
  if (error instanceof ApiError) return error.message;
  return "Couldn't reach the server. Your workout is kept on this device; try again when you have a connection.";
}

function SetCard({
  index,
  set,
  missingCount,
  onChange,
  onToggleDone,
  onDuplicate,
  onRemove,
}: {
  index: number;
  set: DraftSet;
  missingCount: boolean;
  onChange: (set: DraftSet) => void;
  onToggleDone: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  return (
    <Card
      withBorder
      padding="sm"
      style={set.done ? { borderColor: "var(--mantine-color-teal-6)" } : undefined}
    >
      <Group justify="space-between" wrap="nowrap" align="flex-start" mb={6}>
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text fw={500} truncate>
            {index + 1}. {set.exercise.name}
          </Text>
          {set.hint && (
            <Text size="xs" c="dimmed">
              {set.hint}
            </Text>
          )}
        </Stack>
        <Group gap={6} wrap="nowrap">
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon variant="subtle" aria-label={`Options for set ${index + 1}`}>
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconCopy size={16} />} onClick={onDuplicate}>
                Add another set of this
              </Menu.Item>
              <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={onRemove}>
                Remove
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <ActionIcon
            size={44}
            radius="xl"
            color="primary"
            variant={set.done ? "filled" : "default"}
            aria-pressed={set.done}
            aria-label={set.done ? `Set ${index + 1} done; tap to undo` : `Mark set ${index + 1} done`}
            onClick={onToggleDone}
          >
            <IconCheck size={24} opacity={set.done ? 1 : 0.3} />
          </ActionIcon>
        </Group>
      </Group>
      <SetFields
        shape={set.exercise}
        implements={set.implements}
        values={set.values}
        countError={missingCount}
        onChange={(values) => onChange({ ...set, values })}
      />
    </Card>
  );
}

export function WorkoutSessionPage({ mode }: { mode: WorkoutDraft["mode"] }) {
  const navigate = useNavigate();
  const units = useUnits();
  const saveWorkout = useSaveWorkout();
  const replaceSets = useReplaceSets();
  const [draft, setDraft] = useState(() => loadDraft(mode));
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [restUntil, setRestUntil] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState<"finish" | "discard" | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== "new") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [mode]);

  const update = useCallback((next: WorkoutDraft) => {
    setDraft(next);
    saveDraft(next); // every change is kept on the device
  }, []);
  const stopRest = useCallback((until: number | null) => setRestUntil(until), []);

  if (!draft) return <Navigate to="/workouts" replace />;

  const done = draft.sets.filter((s) => s.done).length;
  const notDone = draft.sets.length - done;
  const saving = saveWorkout.isPending || replaceSets.isPending;
  const error = saveWorkout.error ?? replaceSets.error;
  // The phone is offline: the save waits, and goes out by itself once it's back online.
  const waiting = saveWorkout.isPaused || replaceSets.isPaused;

  /** Change the sets. After a Finish that couldn't be saved, that means the workout went on. */
  function setSets(sets: DraftSet[]) {
    update({ ...draft!, sets, finishedAt: undefined });
  }

  function setAt(index: number, set: DraftSet) {
    setSets(draft!.sets.map((s, i) => (i === index ? set : s)));
  }

  function toggleDone(index: number) {
    const set = draft!.sets[index];
    if (!set.done && !hasCount(set.values, set.exercise)) {
      setMissing((m) => new Set(m).add(set.key));
      return;
    }
    setMissing((m) => {
      const next = new Set(m);
      next.delete(set.key);
      return next;
    });
    setAt(index, { ...set, done: !set.done });
    if (!set.done && mode === "new") setRestUntil(restEndsAt());
  }

  /** Followed along: mark a set done, keeping how long a timed one actually took. */
  function completeSet(index: number, seconds: number | null) {
    const set = draft!.sets[index];
    const values =
      seconds !== null && set.exercise.counts === "time"
        ? { ...set.values, duration: formatDuration(seconds) }
        : set.values;
    setAt(index, { ...set, values, done: true });
  }

  function duplicate(index: number) {
    const copy = { ...draft!.sets[index], key: crypto.randomUUID(), done: false, hint: null };
    setSets([...draft!.sets.slice(0, index + 1), copy, ...draft!.sets.slice(index + 1)]);
  }

  function finish() {
    if (done === 0) {
      notifications.show({ color: "red", message: "Mark at least one set done first." });
      return;
    }
    if (mode === "new" && notDone > 0 && confirming !== "finish") {
      setConfirming("finish");
      return;
    }
    if (saving) return; // a second tap while the first save is under way
    const id = draft!.id;
    // The draft is cleared when the save lands, even if this screen was left meanwhile (a
    // save waiting for a connection); the screen moves on only if it's still open.
    const goTo = (activityId: string) => {
      clearSavedDraft(mode, id);
      notifications.show({ message: mode === "new" ? "Workout saved" : "Sets updated" });
      if (mounted.current) navigate(`/activities/${activityId}`);
    };
    const failed = () => undefined; // shown from the mutation's error
    if (mode === "new") {
      // It ended at the first tap: trying again later, once there's a connection, keeps that.
      const finished = draft!.finishedAt ? draft! : { ...draft!, finishedAt: new Date().toISOString() };
      if (finished !== draft) update(finished);
      saveWorkout.mutateAsync(workoutPayload(finished)).then((w) => goTo(w.activity.id), failed);
    } else {
      replaceSets.mutateAsync({ activityId: id, sets: setsPayload(draft!) }).then(() => goTo(id), failed);
    }
  }

  function discard() {
    clearDraft(mode);
    navigate(mode === "new" ? "/workouts" : `/activities/${draft!.id}`);
  }

  // Stopped at the first Finish, while that save waits for a connection.
  const end = draft.finishedAt ? new Date(draft.finishedAt).getTime() : now;
  const elapsed = (end - new Date(draft.startedAt).getTime()) / 1000;
  const view = mode === "new" ? draftView(draft) : "list";

  return (
    <Container size="sm" p={0} pb={96}>
      <Stack>
        <Stack gap={4}>
          <Title order={2}>{mode === "new" ? draft.title : `Edit sets: ${draft.title}`}</Title>
          {mode === "new" && (
            <Text size="sm" c="dimmed">
              Started{" "}
              {new Date(draft.startedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}{" "}
              · {formatDuration(Math.max(elapsed, 0))}
            </Text>
          )}
          {draft.sets.length > 0 && view === "list" && (
            <>
              <Progress value={(done / draft.sets.length) * 100} aria-hidden />
              <Text size="xs" c="dimmed">
                {done} of {draft.sets.length} sets done
              </Text>
            </>
          )}
        </Stack>
        {mode === "new" && draft.sets.length > 0 && (
          <SegmentedControl
            fullWidth
            value={view}
            onChange={(next) => update({ ...draft, view: next as "list" | "follow" })}
            data={[
              { value: "list", label: "All sets" },
              { value: "follow", label: "Follow along" },
            ]}
          />
        )}

        {view === "follow" && (
          <FollowAlong
            sets={draft.sets}
            onChangeSet={setAt}
            onCompleteSet={completeSet}
          />
        )}
        {view === "list" && draft.sets.map((set, index) => (
          <SetCard
            key={set.key}
            index={index}
            set={set}
            missingCount={missing.has(set.key)}
            onChange={(next) => {
              setAt(index, next);
              // Clear the "Required" marker as soon as the set has its count.
              if (missing.has(next.key) && hasCount(next.values, next.exercise)) {
                setMissing((m) => {
                  const rest = new Set(m);
                  rest.delete(next.key);
                  return rest;
                });
              }
            }}
            onToggleDone={() => toggleDone(index)}
            onDuplicate={() => duplicate(index)}
            onRemove={() => setSets(draft.sets.filter((_, i) => i !== index))}
          />
        ))}
        {view === "list" && (
          <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setPicking(true)}>
            Add exercise
          </Button>
        )}

        {mode === "new" && (
          <>
            <RpePicker value={draft.rpe} onChange={(rpe) => update({ ...draft, rpe })} />
            <Textarea
              label="Notes"
              autosize
              minRows={1}
              placeholder="How it went"
              value={draft.notes}
              onChange={(event) => update({ ...draft, notes: event.currentTarget.value })}
            />
          </>
        )}

        {error && <Alert color="red">{saveErrorMessage(error)}</Alert>}
        {waiting && (
          <Alert color="yellow">
            No connection: this is saved as soon as there is one. Your workout is kept on this device.
          </Alert>
        )}
        {confirming === "finish" && (
          <Alert color="yellow" title={`${notDone} ${notDone === 1 ? "set isn't" : "sets aren't"} marked done`}>
            They'll be left out of the saved workout.
            <Group gap="xs" mt="xs">
              <Button size="xs" onClick={finish} loading={saving}>
                Finish anyway
              </Button>
              <Button size="xs" variant="default" onClick={() => setConfirming(null)}>
                Keep going
              </Button>
            </Group>
          </Alert>
        )}
        {confirming === "discard" && (
          <Alert color="red" title={mode === "new" ? "Discard this workout?" : "Discard these changes?"}>
            Nothing will be saved.
            <Group gap="xs" mt="xs">
              <Button size="xs" color="red" onClick={discard}>
                Discard
              </Button>
              <Button size="xs" variant="default" onClick={() => setConfirming(null)}>
                Keep it
              </Button>
            </Group>
          </Alert>
        )}

        <Group justify="space-between">
          <Button variant="subtle" color="red" onClick={() => setConfirming("discard")}>
            Discard
          </Button>
          <Button onClick={finish} loading={saving && confirming !== "finish"}>
            {mode === "new" ? "Finish workout" : "Save sets"}
          </Button>
        </Group>
      </Stack>

      {view === "list" && <RestTimer until={restUntil} onChange={stopRest} />}
      <ExercisePicker
        opened={picking}
        profileUnit={units.lifting}
        onClose={() => setPicking(false)}
        onPick={(exercise) => setSets([...draft.sets, blankSet(exercise, units.lifting)])}
      />
    </Container>
  );
}
