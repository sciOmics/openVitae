import {
  Alert,
  Button,
  Card,
  Center,
  Container,
  Group,
  Input,
  Loader,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  TagsInput,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useActivityTypes } from "../api/activities";
import type { BagWorkout, BagWorkoutInput, Technique } from "../api/client";
import { useBagWorkouts, useDeleteBagWorkout, useSaveBagWorkout, useTechniques } from "../api/techniques";
import { BackLink } from "../components/BackLink";
import { DurationInput } from "../components/DurationInput";
import { martialArtsOptions } from "../lib/activityTypes";
import { PACE_LABEL } from "../lib/bagTimer";
import { formatDuration, parseDuration } from "../lib/units";

/** Offered as you type a callout, with the techniques in your library. */
const STRIKES = [
  "Jab",
  "Cross",
  "Lead hook",
  "Rear hook",
  "Uppercut",
  "Jab, cross",
  "Jab, cross, hook",
  "Teep",
  "Lead roundhouse",
  "Rear roundhouse",
  "Switch kick",
  "Knee",
  "Elbow",
  "Check",
  "Slip",
  "Roll",
];

const WARNINGS = [
  { value: "0", label: "None" },
  { value: "5", label: "5 seconds" },
  { value: "10", label: "10 seconds" },
  { value: "15", label: "15 seconds" },
  { value: "30", label: "30 seconds" },
];

export function BagWorkoutEditorPage() {
  const { workoutId } = useParams();
  const workouts = useBagWorkouts();
  const techniques = useTechniques();
  if (workouts.isError) return <Alert color="red">{workouts.error.message}</Alert>;
  if (!workouts.data || !techniques.data) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const workout = workouts.data.find((w) => w.id === workoutId);
  if (workoutId && !workout) return <Alert color="red">Bag workout not found.</Alert>;
  return <Editor key={workout?.id ?? "new"} workout={workout} techniques={techniques.data} />;
}

function sameEvery(rounds: string[][]): boolean {
  return rounds.every((r) => r.join("\n") === rounds[0].join("\n"));
}

function Editor({ workout, techniques }: { workout: BagWorkout | undefined; techniques: Technique[] }) {
  const navigate = useNavigate();
  const types = useActivityTypes();
  const save = useSaveBagWorkout();
  const remove = useDeleteBagWorkout();
  const [name, setName] = useState(workout?.name ?? "");
  const [discipline, setDiscipline] = useState(workout?.discipline ?? "muay_thai");
  const [count, setCount] = useState<number | string>(workout?.rounds.length ?? 5);
  const [roundText, setRoundText] = useState(formatDuration(workout?.round_s ?? 180));
  const [restText, setRestText] = useState(formatDuration(workout?.rest_s ?? 60));
  const [warning, setWarning] = useState(String(workout?.warning_s ?? 10));
  const [pace, setPace] = useState<BagWorkoutInput["pace"]>((workout?.pace as BagWorkoutInput["pace"]) ?? "medium");
  const [order, setOrder] = useState<BagWorkoutInput["callout_order"]>(
    (workout?.callout_order as BagWorkoutInput["callout_order"]) ?? "random",
  );
  const [same, setSame] = useState(workout ? sameEvery(workout.rounds) : true);
  // One list per round; with the same callouts every round, the first is used for all.
  const [rounds, setRounds] = useState<string[][]>(workout?.rounds ?? [[]]);
  const [notes, setNotes] = useState(workout?.notes ?? "");
  const [archived, setArchived] = useState(workout?.archived ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const n = typeof count === "number" ? count : Number(count) || 0;
  // Rounds added take the callouts of the last one, which is usually what's wanted.
  const lists = Array.from({ length: Math.max(n, 1) }, (_, i) => rounds[i] ?? rounds[rounds.length - 1] ?? []);
  const suggestions = useMemo(() => {
    const names = techniques.filter((t) => !t.archived && t.discipline === discipline).map((t) => t.name);
    return [...new Set([...STRIKES, ...names])];
  }, [techniques, discipline]);

  const setList = (index: number, list: string[]) =>
    setRounds(() => {
      const next = [...lists];
      next[index] = list;
      return next;
    });

  function submit() {
    if (!name.trim()) return setProblem("Give the workout a name");
    const roundS = parseDuration(roundText, "seconds");
    const restS = restText.trim() ? parseDuration(restText, "seconds") : 0;
    if (!roundS || roundS < 10) return setProblem("A round is at least 10 seconds");
    if (restS === null) return setProblem("Rest isn't a length of time");
    if (n < 1 || n > 30) return setProblem("Between 1 and 30 rounds");
    setProblem(null);
    const body: BagWorkoutInput = {
      name: name.trim(),
      discipline,
      round_s: Math.round(roundS),
      rest_s: Math.round(restS),
      warning_s: Number(warning),
      pace,
      callout_order: order,
      rounds: same ? lists.map(() => lists[0]) : lists,
      notes: notes.trim() || null,
      archived,
    };
    save.mutate({ id: workout?.id, body }, { onSuccess: (saved) => navigate(`/martial-arts/bag/${saved.id}`, { replace: true }) });
  }

  const calloutsInput = (index: number, label: string) => (
    <TagsInput
      key={index}
      label={label}
      placeholder="Type one, then Enter"
      data={suggestions}
      value={lists[index]}
      onChange={(list) => setList(index, list)}
      splitChars={[]}
      maxTags={40}
      clearable
    />
  );

  const error = problem ?? save.error?.message ?? remove.error?.message;
  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink
          to={workout ? `/martial-arts/bag/${workout.id}` : "/martial-arts/techniques?tab=bag"}
          label={workout ? workout.name : "Bag workouts"}
        />
        <Title order={2}>{workout ? "Edit bag workout" : "New bag workout"}</Title>
        <Text size="sm" c="dimmed">
          Rounds on the bag or pads, timed, with techniques called out during each round.
        </Text>
        <TextInput label="Name" placeholder="e.g. Five rounds of basics" value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <Select
          label="Discipline"
          data={martialArtsOptions(types.data ?? [], discipline)}
          value={discipline}
          onChange={(value) => value && setDiscipline(value)}
          allowDeselect={false}
        />
        <SimpleGrid cols={{ base: 1, xs: 3 }}>
          <NumberInput label="Rounds" min={1} max={30} allowDecimal={false} value={count} onChange={setCount} />
          <DurationInput label="Each round" parts="ms" value={roundText} onChange={setRoundText} />
          <DurationInput label="Rest between" parts="ms" value={restText} onChange={setRestText} />
        </SimpleGrid>
        <Select
          label="Warning before a round ends"
          data={WARNINGS}
          value={warning}
          onChange={(value) => value && setWarning(value)}
          allowDeselect={false}
        />

        <Card withBorder padding="sm">
          <Stack gap="sm">
            <div>
              <Text fw={600}>Callouts</Text>
              <Text size="sm" c="dimmed">
                What's called out during a round: a strike, or a combination such as "jab, cross,
                hook". Pick from the list, which has your techniques too, or type your own. A round
                with none is timed only.
              </Text>
            </div>
            <Switch label="The same callouts every round" checked={same} onChange={(e) => setSame(e.currentTarget.checked)} />
            {same ? calloutsInput(0, "Every round") : lists.map((_, i) => calloutsInput(i, `Round ${i + 1}`))}
            <Input.Wrapper label="Pace" description={PACE_LABEL[pace ?? "medium"]}>
              <SegmentedControl
                mt={4}
                fullWidth
                value={pace}
                onChange={(value) => setPace(value as BagWorkoutInput["pace"])}
                data={[
                  { value: "slow", label: "Slow" },
                  { value: "medium", label: "Medium" },
                  { value: "fast", label: "Fast" },
                ]}
              />
            </Input.Wrapper>
            <Input.Wrapper
              label="Order"
              description={order === "random" ? "Any of them, never the same twice in a row, so you react" : "Down the list and round again, to learn a sequence"}
            >
              <SegmentedControl
                mt={4}
                fullWidth
                value={order}
                onChange={(value) => setOrder(value as BagWorkoutInput["callout_order"])}
                data={[
                  { value: "random", label: "Random" },
                  { value: "in_order", label: "In order" },
                ]}
              />
            </Input.Wrapper>
          </Stack>
        </Card>

        <Textarea label="Notes" autosize minRows={2} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
        {workout && <Switch label="Archived" checked={archived} onChange={(e) => setArchived(e.currentTarget.checked)} />}
        {error && <Alert color="red">{error}</Alert>}
        <Button onClick={submit} loading={save.isPending}>
          Save bag workout
        </Button>
        {workout &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button
                color="red"
                loading={remove.isPending}
                onClick={() => remove.mutate(workout.id, { onSuccess: () => navigate("/martial-arts/techniques?tab=bag", { replace: true }) })}
              >
                Delete it
              </Button>
              <Button variant="default" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </Group>
          ) : (
            <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
              Delete bag workout
            </Button>
          ))}
      </Stack>
    </Container>
  );
}
