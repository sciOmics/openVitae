import {
  ActionIcon,
  Badge,
  Button,
  Card,
  Group,
  Progress,
  RingProgress,
  Stack,
  Text,
} from "@mantine/core";
import {
  IconCheck,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerSkipBack,
  IconPlayerSkipForward,
  IconVolume,
  IconVolumeOff,
} from "@tabler/icons-react";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { useWakeLock } from "../../hooks/useWakeLock";
import { cue, setSoundOn, soundOn, unlockSound } from "../../lib/cues";
import {
  follow,
  initialState,
  routineSteps,
  type FollowAction,
  type FollowState,
} from "../../lib/followAlong";
import { describeSet, hasCount, valuesToApi } from "../../lib/sets";
import { formatDuration } from "../../lib/units";
import { runNote, setRuns, type DraftSet } from "../../lib/workoutDraft";
import { NotesText } from "../techniques/TechniqueBits";
import { SetFields } from "./SetFields";

const SIDE_LABEL = { left: "Left side", right: "Right side" };

/**
 * One step at a time, with a timer: holds count down (each side in turn) and move on by
 * themselves after a short get-ready pause; reps are tapped off. The screen stays on.
 */
export function FollowAlong({
  sets,
  onChangeSet,
  onCompleteSet,
}: {
  sets: DraftSet[];
  onChangeSet: (index: number, set: DraftSet) => void;
  /** A set is done; ``seconds`` is how long a timed one actually took. */
  onCompleteSet: (index: number, seconds: number | null) => void;
}) {
  const steps = useMemo(() => routineSteps(sets), [sets]);
  const runs = useMemo(() => setRuns(sets), [sets]);
  const [state, setState] = useState<FollowState>(() => initialState(steps, sets));
  const [now, setNow] = useState(() => Date.now());
  const [sound, setSound] = useState(soundOn);
  useWakeLock(true);

  const step = steps[state.step];
  const set = step ? sets[step.setIndex] : undefined;
  const ticking = state.phase === "running" || state.phase === "getReady";
  const countingDown =
    state.phase === "getReady" || (state.phase === "running" && step?.kind === "countdown");

  function act(action: FollowAction) {
    const result = follow(state, action, steps);
    if (action.type === "timeUp") cue(state.phase === "getReady" ? "go" : "end");
    setState(result.state);
    setNow(Date.now());
    if (result.completed) onCompleteSet(result.completed.setIndex, result.completed.seconds);
  }

  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [ticking]);

  // Countdowns end on their own, even if the display isn't refreshing.
  const timeUp = useEffectEvent(() => act({ type: "timeUp", now: Date.now() }));
  useEffect(() => {
    if (!countingDown || state.mark === null) return;
    const timeout = setTimeout(timeUp, Math.max(0, state.mark - Date.now()));
    return () => clearTimeout(timeout);
  }, [countingDown, state.mark]);

  const secondsLeft =
    countingDown && state.mark !== null ? Math.max(0, Math.ceil((state.mark - now) / 1000)) : null;
  useEffect(() => {
    if (secondsLeft !== null && secondsLeft > 0 && secondsLeft <= 3) cue("tick");
  }, [secondsLeft]);

  const done = sets.filter((s) => s.done).length;
  const next = steps[state.step + 1];
  const nextSet = next ? sets[next.setIndex] : undefined;

  if (!step || !set || state.phase === "finished") {
    return (
      <Card withBorder padding="lg">
        <Stack align="center" gap="xs">
          <IconCheck size={40} color="var(--mantine-color-teal-6)" />
          <Text fw={600} size="lg">
            {done === sets.length ? "All done" : "End of the routine"}
          </Text>
          <Text size="sm" c="dimmed" ta="center">
            {done === sets.length
              ? "Save it with Finish workout below."
              : `${sets.length - done} not done. Go back to do them, or finish without them.`}
          </Text>
          <Button variant="subtle" leftSection={<IconPlayerSkipBack size={16} />} onClick={() => act({ type: "back" })}>
            Back
          </Button>
        </Stack>
      </Card>
    );
  }

  // The big number: what's left of a countdown, the time held so far, or the target.
  let display: string;
  let fraction = 0;
  if (state.phase === "getReady") {
    display = String(secondsLeft ?? 0);
  } else if (step.kind === "countdown") {
    const left =
      state.phase === "running" ? secondsLeft! : state.phase === "paused" ? Math.ceil(state.held! / 1000) : step.seconds!;
    display = formatDuration(left);
    fraction = 1 - left / step.seconds!;
  } else if (step.kind === "stopwatch") {
    const elapsed =
      state.phase === "running" ? (now - state.mark!) / 1000 : state.phase === "paused" ? state.held! / 1000 : 0;
    display = formatDuration(Math.max(0, Math.floor(elapsed)));
  } else {
    display = describeSet({ ...valuesToApi(set.values, set.exercise), implements: set.implements }, set.exercise);
  }
  // The template's note for this exercise, from whichever of its sets has it.
  const run = runs.find((r) => step.setIndex >= r.start && step.setIndex < r.start + r.sets.length);
  const note = run ? runNote(run.sets) : null;
  const switching = state.phase === "getReady" && state.step > 0 && steps[state.step - 1].setIndex === step.setIndex;
  const countReady = hasCount(set.values, set.exercise);

  return (
    <Card withBorder padding="md">
      <Stack gap="sm">
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm" c="dimmed">
            {done} of {sets.length} done
          </Text>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={sound ? "Turn timer sounds off" : "Turn timer sounds on"}
            onClick={() => {
              setSoundOn(!sound);
              setSound(!sound);
              if (!sound) unlockSound();
            }}
          >
            {sound ? <IconVolume size={18} /> : <IconVolumeOff size={18} />}
          </ActionIcon>
        </Group>
        <Progress value={(done / sets.length) * 100} size="sm" aria-hidden />

        <Stack gap={4} align="center" ta="center">
          {state.phase === "getReady" && (
            <Text size="sm" fw={600} c="primary" tt="uppercase">
              {switching ? "Switch sides" : "Get ready"}
            </Text>
          )}
          <Text fw={700} size="xl" lh={1.2}>
            {set.exercise.name}
          </Text>
          {step.side && <Badge variant="light">{SIDE_LABEL[step.side]}</Badge>}
          {note && <NotesText text={note} size="sm" c="dimmed" />}
          {/* Last time's numbers, or the target, unless that's just what the display shows. */}
          {set.hint && step.kind === "manual" && !set.hint.endsWith(`: ${display}`) && (
            <Text size="xs" c="dimmed">
              {set.hint}
            </Text>
          )}
        </Stack>

        <Group justify="center">
          {step.kind === "manual" && state.phase !== "getReady" ? (
            <Text fz={36} fw={700} ta="center" style={{ fontVariantNumeric: "tabular-nums" }}>
              {display || "Tap Done when finished"}
            </Text>
          ) : (
            <RingProgress
              size={200}
              thickness={10}
              roundCaps
              sections={[{ value: Math.min(100, fraction * 100), color: "primary" }]}
              label={
                <Text
                  ta="center"
                  fz={44}
                  fw={700}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                  aria-live={state.phase === "getReady" ? "polite" : "off"}
                >
                  {display}
                </Text>
              }
            />
          )}
        </Group>
        {state.phase === "paused" && (
          <Text ta="center" size="sm" c="dimmed">
            Paused
          </Text>
        )}
        {step.kind === "stopwatch" && state.phase === "ready" && (
          <Text ta="center" size="sm" c="dimmed">
            No target: hold as long as you like, then tap Stop.
          </Text>
        )}

        {step.kind === "manual" && state.phase === "ready" && (
          <Group justify="center">
            <SetFields
              shape={set.exercise}
              implements={set.implements}
              values={set.values}
              countError={!countReady}
              onChange={(values) => onChangeSet(step.setIndex, { ...set, values })}
            />
          </Group>
        )}

        <Group grow>
          {state.phase === "getReady" && (
            <Button size="lg" onClick={() => act({ type: "done", now: Date.now() })}>
              Start now
            </Button>
          )}
          {state.phase === "ready" && step.kind !== "manual" && (
            <Button
              size="lg"
              leftSection={<IconPlayerPlay size={20} />}
              onClick={() => {
                unlockSound();
                act({ type: "start", now: Date.now() });
              }}
            >
              Start
            </Button>
          )}
          {state.phase === "ready" && step.kind === "manual" && (
            <Button
              size="lg"
              leftSection={<IconCheck size={20} />}
              disabled={!countReady}
              onClick={() => {
                unlockSound();
                act({ type: "done", now: Date.now() });
              }}
            >
              Done
            </Button>
          )}
          {state.phase === "running" && (
            <Button
              size="lg"
              variant="default"
              leftSection={<IconPlayerPause size={20} />}
              onClick={() => act({ type: "pause", now: Date.now() })}
            >
              Pause
            </Button>
          )}
          {state.phase === "paused" && (
            <Button
              size="lg"
              leftSection={<IconPlayerPlay size={20} />}
              onClick={() => act({ type: "resume", now: Date.now() })}
            >
              Resume
            </Button>
          )}
          {(state.phase === "running" || state.phase === "paused") && (
            <Button
              size="lg"
              variant={step.kind === "stopwatch" ? "filled" : "light"}
              leftSection={<IconCheck size={20} />}
              onClick={() => act({ type: "done", now: Date.now() })}
            >
              {step.kind === "stopwatch" ? "Stop" : "Done"}
            </Button>
          )}
        </Group>

        <Group justify="space-between">
          <Button
            variant="subtle"
            size="compact-sm"
            leftSection={<IconPlayerSkipBack size={14} />}
            disabled={state.step === 0}
            onClick={() => act({ type: "back" })}
          >
            Back
          </Button>
          <Button
            variant="subtle"
            size="compact-sm"
            rightSection={<IconPlayerSkipForward size={14} />}
            onClick={() => act({ type: "skip" })}
          >
            Skip
          </Button>
        </Group>
        {nextSet && (
          <Text size="sm" c="dimmed" ta="center">
            Up next: {nextSet.exercise.name}
            {next.side && ` (${SIDE_LABEL[next.side].toLowerCase()})`}
          </Text>
        )}
      </Stack>
    </Card>
  );
}
