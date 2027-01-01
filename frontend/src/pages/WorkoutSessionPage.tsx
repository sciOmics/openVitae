import {
  Affix,
  Alert,
  Button,
  Container,
  Group,
  Paper,
  Progress,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPlayerPause, IconPlayerPlay, IconPlus } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { ApiError } from "../api/client";
import { useProfile } from "../api/profile";
import { useReplaceSets, useSaveWorkout } from "../api/strength";
import { RpePicker } from "../components/activities/RpePicker";
import { CancelWorkoutSheet } from "../components/strength/CancelWorkoutSheet";
import { ExerciseCard } from "../components/strength/ExerciseCard";
import { ExercisePicker } from "../components/strength/ExercisePicker";
import { FollowAlong } from "../components/strength/FollowAlong";
import { RestTimer } from "../components/strength/RestTimer";
import { useUnits } from "../hooks/useUnits";
import { restEndsAt, restSeconds } from "../lib/rest";
import { hasCount } from "../lib/sets";
import { formatDuration } from "../lib/units";
import {
  activeSeconds,
  blankSet,
  clearDraft,
  clearSavedDraft,
  draftView,
  loadDraft,
  saveDraft,
  setRuns,
  setsPayload,
  togglePause,
  workoutPayload,
  type DraftSet,
  type WorkoutDraft,
} from "../lib/workoutDraft";

/** Words for a failed save: offline is normal at a gym, and nothing is lost. */
function saveErrorMessage(error: Error): string {
  if (error instanceof ApiError) return error.message;
  return "Couldn't reach the server. Your workout is kept on this device; try again when you have a connection.";
}

/** How long the workout has gone on, less any pauses, ticking on its own so the sets don't
 * redraw every second. */
function Elapsed({ draft }: { draft: WorkoutDraft }) {
  const [now, setNow] = useState(() => Date.now());
  const stopped = Boolean(draft.finishedAt || draft.pausedAt);
  useEffect(() => {
    if (stopped) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [stopped]);
  // Stopped at the first Finish, while that save waits for a connection, and while paused.
  const end = draft.finishedAt ? new Date(draft.finishedAt) : draft.pausedAt ? new Date(draft.pausedAt) : new Date(now);
  return <>{formatDuration(Math.floor(activeSeconds(draft, end)))}</>;
}

export function WorkoutSessionPage({ mode }: { mode: WorkoutDraft["mode"] }) {
  const navigate = useNavigate();
  const units = useUnits();
  const saveWorkout = useSaveWorkout();
  const replaceSets = useReplaceSets();
  const [draft, setDraft] = useState(() => loadDraft(mode));
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const profile = useProfile();
  const [restUntil, setRestUntil] = useState<number | null>(null);
  // While paused: the seconds of rest that were left, to carry on with.
  const [restLeft, setRestLeft] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [confirming, setConfirming] = useState<"finish" | "discard" | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The draft as it is now, for an Undo tapped after other changes.
  const latest = useRef(draft);
  const update = useCallback((next: WorkoutDraft) => {
    latest.current = next;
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

  function changeSets(changes: [number, DraftSet][]) {
    const byIndex = new Map(changes);
    setSets(draft!.sets.map((s, i) => byIndex.get(i) ?? s));
    // Clear the "first" marker as soon as a set has its count.
    for (const [, next] of changes) {
      if (missing.has(next.key) && hasCount(next.values, next.exercise)) {
        setMissing((m) => {
          const rest = new Set(m);
          rest.delete(next.key);
          return rest;
        });
      }
    }
  }

  /** Take sets out, with an Undo that puts them back where they were. */
  function remove(indices: number[], what: string) {
    const removed = indices.map((i) => [i, draft!.sets[i]] as const);
    setSets(draft!.sets.filter((_, i) => !indices.includes(i)));
    const id = `removed-${removed[0][1].key}`;
    notifications.show({
      id,
      message: (
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm">{what} removed</Text>
          <Button
            size="compact-sm"
            variant="subtle"
            onClick={() => {
              notifications.hide(id);
              const sets = [...(latest.current?.sets ?? [])];
              for (const [index, set] of removed) {
                if (!sets.some((s) => s.key === set.key)) sets.splice(Math.min(index, sets.length), 0, set);
              }
              update({ ...latest.current!, sets, finishedAt: undefined });
            }}
          >
            Undo
          </Button>
        </Group>
      ),
    });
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
    if (!set.done && mode === "new" && !draft!.pausedAt) {
      setRestUntil(restEndsAt(restSeconds(set.exercise, profile.data?.rest_s ?? 90)));
    }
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

  /** Another set like ``index``, after it. */
  function duplicate(index: number) {
    const copy = { ...draft!.sets[index], key: crypto.randomUUID(), done: false, hint: null, previous: null, rir: null, rpe: null, feel: null };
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

  /** Pause the workout's clock and any rest, or carry on where they were. */
  function pause() {
    if (draft!.pausedAt) {
      if (restLeft !== null) setRestUntil(Date.now() + restLeft * 1000);
      setRestLeft(null);
    } else if (restUntil !== null) {
      const left = Math.ceil((restUntil - Date.now()) / 1000);
      setRestLeft(left > 0 ? left : null);
      setRestUntil(null);
    }
    update(togglePause(draft!));
  }

  function discard() {
    clearDraft(mode);
    navigate(mode === "new" ? "/workouts" : `/activities/${draft!.id}`);
  }

  const view = mode === "new" ? draftView(draft) : "list";

  return (
    // Room at the bottom for the Finish bar and the rest timer.
    <Container size="sm" p={0} pb={180}>
      <Stack>
        <Stack gap={4}>
          <Group justify="space-between" wrap="nowrap" align="flex-start">
            <Title order={2}>{mode === "new" ? draft.title : `Edit sets: ${draft.title}`}</Title>
            <Group gap={4} wrap="nowrap" mt={4} style={{ flexShrink: 0 }}>
              {mode === "new" && (
                <Button
                  variant="subtle"
                  color="gray"
                  size="compact-md"
                  leftSection={draft.pausedAt ? <IconPlayerPlay size={16} /> : <IconPlayerPause size={16} />}
                  aria-label={draft.pausedAt ? "Resume workout" : "Pause workout"}
                  onClick={pause}
                >
                  {draft.pausedAt ? "Resume" : "Pause"}
                </Button>
              )}
              <Button
                variant="subtle"
                color="gray"
                size="compact-md"
                aria-label={mode === "new" ? "Cancel workout" : "Discard changes"}
                onClick={() => setConfirming("discard")}
              >
                Cancel
              </Button>
            </Group>
          </Group>
          {mode === "new" && (
            <Text size="sm" c="dimmed">
              Started{" "}
              {new Date(draft.startedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}{" "}
              · <Elapsed draft={draft} />
              {draft.pausedAt && " · Paused"}
            </Text>
          )}
          {draft.sets.length > 0 && view === "list" && (
            <Progress value={(done / draft.sets.length) * 100} aria-hidden />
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
        {view === "list" &&
          setRuns(draft.sets).map((run) => (
            <ExerciseCard
              key={run.sets[0].key}
              run={run}
              missing={missing}
              onChange={changeSets}
              onToggleDone={toggleDone}
              onAddSet={() => duplicate(run.start + run.sets.length - 1)}
              onDeleteSet={(index) => remove([index], `Set ${index - run.start + 1} of ${run.exercise.name}`)}
              onRemove={() =>
                remove(
                  run.sets.map((_, i) => run.start + i),
                  run.exercise.name,
                )
              }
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

      </Stack>

      {/* In place of the tab bar, which a workout hides: the rest timer, and Finish. */}
      <Affix position={{ bottom: "calc(12px + env(safe-area-inset-bottom, 0px))", left: 12, right: 12 }} zIndex={150}>
        <Stack gap="xs" maw={560} mx="auto">
          {view === "list" && <RestTimer until={restUntil} onChange={stopRest} />}
          <Paper shadow="md" withBorder p="xs" radius="md">
            <Stack gap="xs">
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
              <Group justify="space-between" wrap="nowrap">
                <Text size="sm" c="dimmed">
                  {draft.sets.length > 0 ? `${done} of ${draft.sets.length} sets done` : "No sets yet"}
                </Text>
                <Button onClick={finish} loading={saving && confirming !== "finish"}>
                  {mode === "new" ? "Finish workout" : "Save sets"}
                </Button>
              </Group>
            </Stack>
          </Paper>
        </Stack>
      </Affix>

      <CancelWorkoutSheet
        draft={draft}
        opened={confirming === "discard"}
        onClose={() => setConfirming(null)}
        onConfirm={discard}
      />
      <ExercisePicker
        opened={picking}
        profileUnit={units.lifting}
        onClose={() => setPicking(false)}
        onPick={(exercise) => setSets([...draft.sets, blankSet(exercise, units.lifting)])}
      />
    </Container>
  );
}
