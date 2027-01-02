import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  NumberInput,
  Progress,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
  Tooltip,
} from "@mantine/core";
import {
  IconEdit,
  IconMessage,
  IconMessageOff,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerSkipForward,
  IconVolume,
  IconVolumeOff,
} from "@tabler/icons-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useCreateActivity } from "../api/activities";
import type { BagWorkout } from "../api/client";
import { useBagWorkouts } from "../api/techniques";
import { BackLink } from "../components/BackLink";
import { NotesText } from "../components/techniques/TechniqueBits";
import { useWakeLock } from "../hooks/useWakeLock";
import {
  bagPayload,
  bagSummary,
  clock,
  nextCallout,
  nextGap,
  PACE_LABEL,
  phaseAt,
  READY_S,
  totalSeconds,
  type Phase,
} from "../lib/bagTimer";
import { canSpeak, cue, setSoundOn, setVoiceOn, soundOn, speak, unlockSound, voiceOn } from "../lib/cues";
import { todayIso } from "../lib/dates";

export function BagWorkoutPage() {
  const { workoutId } = useParams();
  const workouts = useBagWorkouts();
  if (workouts.isError) return <Alert color="red">{workouts.error.message}</Alert>;
  if (!workouts.data) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const workout = workouts.data.find((w) => w.id === workoutId);
  if (!workout) return <Alert color="red">Bag workout not found.</Alert>;
  return <WorkoutView key={workout.id} workout={workout} />;
}

type Finished = { rounds: number; seconds: number };

function WorkoutView({ workout }: { workout: BagWorkout }) {
  const navigate = useNavigate();
  const [stage, setStage] = useState<"view" | "run" | "log">("view");
  const [finished, setFinished] = useState<Finished>({ rounds: 0, seconds: 0 });

  if (stage === "run") {
    return (
      <Timer
        workout={workout}
        onEnd={(result) => {
          setFinished(result);
          setStage("log");
        }}
      />
    );
  }
  if (stage === "log") {
    return (
      <Container size="sm" p={0}>
        <Stack>
          <Title order={2}>{finished.rounds === workout.rounds.length ? "Done" : "Ended early"}</Title>
          <Text c="dimmed">
            {workout.name}: {finished.rounds} of {workout.rounds.length} rounds.
          </Text>
          <LogForm
            workout={workout}
            finished={finished}
            onSaved={(activityId) => navigate(`/activities/${activityId}`, { replace: true })}
          />
          <Button variant="subtle" color="gray" onClick={() => setStage("view")}>
            Don't log it
          </Button>
        </Stack>
      </Container>
    );
  }

  const same = workout.rounds.every((r) => r.join("\n") === workout.rounds[0].join("\n"));
  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/martial-arts/techniques?tab=bag" label="Bag workouts" />
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <div style={{ minWidth: 0 }}>
            <Title order={2}>{workout.name}</Title>
            <Text size="sm" c="dimmed">
              {bagSummary(workout)} · about {Math.round(totalSeconds(workout) / 60)} min
            </Text>
          </div>
          <Button
            component={Link}
            to={`/martial-arts/bag/${workout.id}/edit`}
            variant="default"
            size="xs"
            leftSection={<IconEdit size={14} />}
            style={{ flexShrink: 0 }}
          >
            Edit
          </Button>
        </Group>
        <Button
          size="md"
          leftSection={<IconPlayerPlay size={18} />}
          onClick={() => {
            // Sound and speech are only allowed after a tap: this one.
            unlockSound();
            speak("");
            setStage("run");
          }}
        >
          Start
        </Button>
        <Text size="sm" c="dimmed">
          {PACE_LABEL[workout.pace]}, {workout.callout_order === "random" ? "in random order" : "in order"}.
          {workout.warning_s ? ` A warning ${workout.warning_s} seconds before each round ends.` : ""} Keep
          this screen open: phones pause the timer when they lock.
        </Text>
        <Stack gap="xs" component="ol" aria-label="Rounds" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {(same ? [workout.rounds[0]] : workout.rounds).map((callouts, i) => (
            <Card key={i} withBorder padding="sm" component="li">
              <Text fw={600} size="sm">
                {same ? (workout.rounds.length === 1 ? "The round" : "Every round") : `Round ${i + 1}`}
              </Text>
              {callouts.length ? (
                <Group gap={6} mt={4}>
                  {callouts.map((c) => (
                    <Badge key={c} variant="light" tt="none" size="lg">
                      {c}
                    </Badge>
                  ))}
                </Group>
              ) : (
                <Text size="sm" c="dimmed">
                  Timed only, nothing called out.
                </Text>
              )}
            </Card>
          ))}
        </Stack>
        {workout.notes && (
          <Card withBorder padding="sm">
            <Text fw={600} mb={4}>
              Notes
            </Text>
            <NotesText text={workout.notes} />
          </Card>
        )}
      </Stack>
    </Container>
  );
}

function phaseKey(phase: Phase): string {
  return phase.kind === "round" ? `round${phase.round}` : phase.kind === "rest" ? `rest${phase.next}` : phase.kind;
}

/** The timer itself. The clock is read from the time Start was tapped, less any pauses, so a
 * phone that slows the page down in the background still keeps the right time. */
function Timer({ workout, onEnd }: { workout: BagWorkout; onEnd: (result: Finished) => void }) {
  const [now, setNow] = useState(() => Date.now());
  const [started] = useState(now);
  const [pausedMs, setPausedMs] = useState(0);
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [sound, setSound] = useState(soundOn);
  const [voice, setVoice] = useState(voiceOn);
  const [callout, setCallout] = useState<{ text: string; n: number } | null>(null);
  // What has been rung and called so far, so each happens once as the clock passes it.
  const last = useRef({ key: "", warned: false, nextAt: 0, count: 0, tick: -1, ended: false });
  useWakeLock(true);

  const elapsedAt = (time: number) => ((pausedAt ?? time) - started - pausedMs) / 1000;
  const elapsed = elapsedAt(now);
  const phase = phaseAt(workout, elapsed);

  const onTick = useEffectEvent(() => {
    const time = Date.now();
    setNow(time);
    if (pausedAt != null) return;
    const at = elapsedAt(time);
    const current = phaseAt(workout, at);
    const state = last.current;
    const key = phaseKey(current);
    if (key !== state.key) {
      state.key = key;
      state.warned = false;
      state.count = 0;
      if (current.kind === "round") {
        cue("go");
        speak(`Round ${current.round}`);
        state.nextAt = at + 2.5;
        setCallout(null);
      } else if (current.kind === "rest") {
        cue("end");
        speak("Rest");
        setCallout(null);
      } else if (current.kind === "done" && !state.ended) {
        state.ended = true;
        cue("end");
        speak("Done");
        onEnd({ rounds: workout.rounds.length, seconds: totalSeconds(workout) - READY_S });
        return;
      }
    }
    if (current.kind === "ready" || current.kind === "rest") {
      const second = Math.ceil(current.left);
      if (second <= 3 && second !== state.tick) {
        state.tick = second;
        cue("tick");
      }
      return;
    }
    if (current.kind !== "round") return;
    if (workout.warning_s && !state.warned && current.left <= workout.warning_s && current.left < workout.round_s - 3) {
      state.warned = true;
      cue("tick");
      window.setTimeout(() => cue("tick"), 180);
      speak(`${workout.warning_s} seconds`);
      state.nextAt = Math.max(state.nextAt, at + 1.5);
      return;
    }
    const callouts = workout.rounds[current.round - 1] ?? [];
    if (callouts.length && at >= state.nextAt && current.left > 1.5) {
      const next = nextCallout(callouts, workout.callout_order, state.count, callout?.text ?? null, Math.random());
      state.count += 1;
      state.nextAt = at + nextGap(workout.pace, Math.random());
      if (next) {
        setCallout({ text: next, n: state.count });
        speak(next);
      }
    }
  });

  useEffect(() => {
    const timer = window.setInterval(onTick, 200);
    return () => window.clearInterval(timer);
  }, []);

  const pause = () => setPausedAt(Date.now());
  const resume = () => {
    if (pausedAt != null) setPausedMs((ms) => ms + Date.now() - pausedAt);
    setPausedAt(null);
    setNow(Date.now());
  };
  const skipRest = () => {
    if (phase.kind !== "rest" && phase.kind !== "ready") return;
    setPausedMs((ms) => ms - phase.left * 1000);
  };
  const end = () => {
    const done = phase.kind === "round" ? phase.round - 1 : phase.kind === "rest" ? phase.next - 1 : 0;
    window.speechSynthesis?.cancel();
    onEnd({ rounds: done, seconds: Math.max(0, elapsed - READY_S) });
  };

  const n = workout.rounds.length;
  const label =
    phase.kind === "ready"
      ? "Get ready"
      : phase.kind === "round"
        ? `Round ${phase.round} of ${n}`
        : phase.kind === "rest"
          ? "Rest"
          : "Done";
  const left = phase.kind === "done" ? 0 : phase.left;
  const length = phase.kind === "round" ? workout.round_s : phase.kind === "rest" ? workout.rest_s : READY_S;
  const warning = phase.kind === "round" && workout.warning_s > 0 && phase.left <= workout.warning_s;
  const color = phase.kind === "round" ? (warning ? "orange" : "teal") : "gray";
  const upNext = phase.kind === "rest" ? workout.rounds[phase.next - 1] : phase.kind === "ready" ? workout.rounds[0] : null;

  return (
    <Container size="sm" p={0}>
      <Stack gap="lg" role="timer" aria-label={workout.name}>
        <Group justify="space-between" wrap="nowrap">
          <Text fw={600} truncate>
            {workout.name}
          </Text>
          <Group gap={4} wrap="nowrap">
            <Tooltip label={sound ? "Sound on" : "Sound off"}>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="lg"
                aria-label={sound ? "Turn sound off" : "Turn sound on"}
                onClick={() => {
                  setSoundOn(!sound);
                  setSound(!sound);
                  unlockSound();
                }}
              >
                {sound ? <IconVolume size={20} /> : <IconVolumeOff size={20} />}
              </ActionIcon>
            </Tooltip>
            {canSpeak() && (
              <Tooltip label={voice ? "Callouts spoken" : "Callouts shown only"}>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size="lg"
                  aria-label={voice ? "Stop speaking callouts" : "Speak callouts"}
                  onClick={() => {
                    setVoiceOn(!voice);
                    setVoice(!voice);
                  }}
                >
                  {voice ? <IconMessage size={20} /> : <IconMessageOff size={20} />}
                </ActionIcon>
              </Tooltip>
            )}
          </Group>
        </Group>

        <Card withBorder padding="lg" radius="lg" bg={`var(--mantine-color-${color}-light)`}>
          <Stack gap={4} align="center">
            <Text fw={700} size="lg" c={`${color}.8`} aria-live="polite">
              {pausedAt != null ? `${label} · Paused` : label}
            </Text>
            <Text
              fw={700}
              style={{ fontSize: "clamp(64px, 22vw, 120px)", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}
              aria-label={`${clock(left)} left`}
            >
              {clock(left)}
            </Text>
            <Progress value={length ? 100 - (left / length) * 100 : 100} color={color} w="100%" mt="sm" aria-hidden />
          </Stack>
        </Card>

        <Center mih={96}>
          {phase.kind === "round" && callout ? (
            <Text
              key={callout.n}
              fw={800}
              ta="center"
              style={{ fontSize: "clamp(36px, 11vw, 64px)", lineHeight: 1.1 }}
              aria-live="assertive"
              data-testid="callout"
            >
              {callout.text}
            </Text>
          ) : upNext && upNext.length ? (
            <Text c="dimmed" ta="center">
              Next: {upNext.join(" · ")}
            </Text>
          ) : null}
        </Center>

        <Group grow>
          {pausedAt != null ? (
            <Button size="lg" leftSection={<IconPlayerPlay size={20} />} onClick={resume}>
              Resume
            </Button>
          ) : (
            <Button size="lg" variant="default" leftSection={<IconPlayerPause size={20} />} onClick={pause}>
              Pause
            </Button>
          )}
          {(phase.kind === "rest" || phase.kind === "ready") && pausedAt == null && (
            <Button size="lg" variant="default" leftSection={<IconPlayerSkipForward size={20} />} onClick={skipRest}>
              {phase.kind === "ready" ? "Start now" : "Skip rest"}
            </Button>
          )}
        </Group>
        <Button variant="subtle" color="red" onClick={end}>
          End workout
        </Button>
      </Stack>
    </Container>
  );
}

function LogForm({ workout, finished, onSaved }: { workout: BagWorkout; finished: Finished; onSaved: (activityId: string) => void }) {
  const create = useCreateActivity();
  const [date, setDate] = useState(todayIso());
  const [minutes, setMinutes] = useState<number | string>(Math.max(1, Math.round(finished.seconds / 60)));
  const [rounds, setRounds] = useState<number | string>(finished.rounds);
  const [rpe, setRpe] = useState<string | null>(null);
  const [notes, setNotes] = useState("");

  async function save() {
    const saved = await create.mutateAsync(
      bagPayload(workout, {
        date,
        minutes: minutes === "" ? null : Number(minutes),
        rpe: rpe ? Number(rpe) : null,
        notes,
        rounds: rounds === "" ? 0 : Number(rounds),
      }),
    );
    onSaved(saved.id);
  }

  return (
    <Stack>
      {create.error && <Alert color="red">{create.error.message}</Alert>}
      <TextInput label="Day" type="date" value={date} onChange={(e) => setDate(e.currentTarget.value)} />
      <SimpleGrid cols={2}>
        <NumberInput label="Rounds" min={0} max={30} allowDecimal={false} value={rounds} onChange={setRounds} />
        <NumberInput label="Minutes" min={1} max={720} allowDecimal={false} value={minutes} onChange={setMinutes} />
      </SimpleGrid>
      <Select
        label="Effort"
        description="1 (very easy) to 10 (all out)"
        placeholder="Not rated"
        data={Array.from({ length: 10 }, (_, i) => String(i + 1))}
        value={rpe}
        onChange={setRpe}
        clearable
      />
      <Textarea label="Notes" autosize minRows={2} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
      <Button onClick={() => void save()} loading={create.isPending} disabled={!date}>
        Log the session
      </Button>
    </Stack>
  );
}
