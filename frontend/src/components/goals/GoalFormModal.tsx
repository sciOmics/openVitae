import {
  Alert,
  Button,
  Group,
  Input,
  Modal,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import type { Exercise, Goal, GoalInput, Metric, Race } from "../../api/client";
import { useCreateGoal, useDeleteGoal, useUpdateGoal } from "../../api/goals";
import { useUnits } from "../../hooks/useUnits";
import { todayIso } from "../../lib/dates";
import { describeTarget, GOAL_KINDS } from "../../lib/goals";
import { metricDisplay } from "../../lib/metrics";
import { RACE_DISTANCES } from "../../lib/planning";
import { useShownMetrics } from "../../lib/shownMetrics";
import {
  formatDuration,
  kgToUnit,
  metresToUnit,
  parseDuration,
  roundTo,
  unitToKg,
  unitToMetres,
} from "../../lib/units";
import { DurationInput } from "../DurationInput";

type Values = {
  kind: Goal["kind"];
  title: string;
  metric: string | null;
  direction: "at_most" | "at_least";
  target: number | string;
  distance: number | string;
  time: string;
  exercise_id: string | null;
  race_id: string | null;
  done_on: string;
  start_date: string;
  target_date: string;
  notes: string;
  archived: boolean;
};

/** Add a goal (``goal`` null) or edit one. */
export function GoalFormModal({
  opened,
  goal,
  metrics,
  exercises,
  races,
  onClose,
}: {
  opened: boolean;
  goal: Goal | null;
  metrics: Metric[];
  exercises: Exercise[];
  races: Race[];
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={goal ? "Edit goal" : "New goal"}>
      <GoalForm
        key={goal?.id ?? "new"}
        goal={goal}
        metrics={metrics}
        exercises={exercises}
        races={races}
        onDone={onClose}
      />
    </Modal>
  );
}

function GoalForm({
  goal,
  metrics,
  exercises,
  races,
  onDone,
}: {
  goal: Goal | null;
  metrics: Metric[];
  exercises: Exercise[];
  races: Race[];
  onDone: () => void;
}) {
  const units = useUnits();
  const { shown } = useShownMetrics();
  const create = useCreateGoal();
  const update = useUpdateGoal();
  const remove = useDeleteGoal();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const targetShown = () => {
    if (!goal || goal.target_value === null) return "";
    if (goal.kind === "metric" && goal.metric) {
      const display = metricDisplay(goal.metric, units.mass);
      return roundTo(display.toDisplay(goal.target_value), display.decimals);
    }
    if (goal.kind === "lift") return roundTo(kgToUnit(goal.target_value, units.lifting), 1);
    return "";
  };
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      kind: goal?.kind ?? "metric",
      title: goal?.title ?? "",
      // Body weight comes first, unless it's turned off.
      metric: goal?.metric ?? metrics.find((m) => shown(m.key) && !m.archived)?.key ?? "body_weight",
      direction: goal?.direction ?? "at_most",
      target: targetShown(),
      distance: goal?.distance_m != null ? roundTo(metresToUnit(goal.distance_m, units.distance), 2) : "",
      time: goal?.kind === "run" && goal.target_value !== null ? formatDuration(goal.target_value) : "",
      exercise_id: goal?.exercise_id ?? null,
      race_id: goal?.race_id ?? null,
      done_on: goal?.done_on ?? "",
      start_date: goal?.start_date ?? todayIso(),
      target_date: goal?.target_date ?? "",
      notes: goal?.notes ?? "",
      archived: goal?.archived ?? false,
    },
    validate: (v) => {
      const errors: Partial<Record<keyof Values, string>> = {};
      const positive = (value: number | string) => value !== "" && Number(value) > 0;
      if (v.kind === "metric") {
        if (!v.metric) errors.metric = "Pick a measurement";
        if (!positive(v.target)) errors.target = "Enter a target";
      }
      if (v.kind === "run") {
        if (!positive(v.distance)) errors.distance = "Enter the distance";
        if (!parseDuration(v.time)) errors.time = "Enter a time, e.g. 49:59";
      }
      if (v.kind === "lift") {
        if (!v.exercise_id) errors.exercise_id = "Pick an exercise";
        if (!positive(v.target)) errors.target = "Enter a target";
      }
      if (v.kind === "completion" && !v.title.trim()) errors.title = "Give it a name";
      if (!v.start_date) errors.start_date = "Pick a date";
      return errors;
    },
  });
  const values = form.values;
  const error = create.error ?? update.error ?? remove.error;
  // Measurements turned off aren't offered, unless the goal already tracks one.
  const metricOptions = metrics
    .filter((m) => shown(m.key) || m.key === values.metric)
    .map((m) => ({ value: m.key, label: m.name }));
  const display = values.metric ? metricDisplay(values.metric, units.mass) : null;
  const liftable = exercises
    .filter((e) => e.load === "weight" && (!e.archived || e.id === values.exercise_id))
    .map((e) => ({ value: e.id, label: e.name }));
  const raceOptions = [...races]
    .sort((a, b) => Number(a.days_until < 0) - Number(b.days_until < 0))
    .map((r) => ({ value: r.id, label: r.name }));

  function body(v: Values): GoalInput {
    let target: number | null = null;
    if (v.kind === "metric" && v.metric) target = metricDisplay(v.metric, units.mass).fromDisplay(Number(v.target));
    if (v.kind === "lift") target = unitToKg(Number(v.target), units.lifting);
    if (v.kind === "run") target = parseDuration(v.time);
    const input: GoalInput = {
      title: v.title.trim(),
      kind: v.kind,
      metric: v.kind === "metric" ? v.metric : null,
      direction: v.kind === "metric" ? v.direction : null,
      distance_m: v.kind === "run" ? unitToMetres(Number(v.distance), units.distance) : null,
      exercise_id: v.kind === "lift" ? v.exercise_id : null,
      race_id: v.kind === "completion" ? v.race_id : null,
      target_value: target,
      start_date: v.start_date,
      target_date: v.target_date || null,
      done_on: v.kind === "completion" ? v.done_on || null : null,
      archived: v.archived,
      notes: v.notes.trim() || null,
    };
    if (!input.title) {
      // Name it after what it asks for, e.g. "Body fat: at most 24.7%".
      const subject =
        v.kind === "metric"
          ? metrics.find((m) => m.key === v.metric)?.name
          : v.kind === "lift"
            ? exercises.find((e) => e.id === v.exercise_id)?.name
            : null;
      const target = describeTarget({ ...input, kind: v.kind } as Goal, units) ?? "Goal";
      input.title = subject ? `${subject}: ${target.charAt(0).toLowerCase()}${target.slice(1)}` : target;
    }
    return input;
  }

  function save(v: Values) {
    if (goal) update.mutate({ id: goal.id, body: body(v) }, { onSuccess: onDone });
    else create.mutate(body(v), { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <Input.Wrapper label="Kind">
          <SegmentedControl fullWidth data={GOAL_KINDS} {...form.getInputProps("kind")} />
        </Input.Wrapper>

        {values.kind === "metric" && (
          <>
            <Select
              label="Measurement"
              data={metricOptions}
              allowDeselect={false}
              {...form.getInputProps("metric")}
              onChange={(next) => {
                form.setFieldValue("metric", next);
                const better = metrics.find((m) => m.key === next)?.better;
                if (better === "down") form.setFieldValue("direction", "at_most");
                if (better === "up") form.setFieldValue("direction", "at_least");
              }}
            />
            <SimpleGrid cols={2}>
              <Input.Wrapper label="Reach">
                <SegmentedControl
                  fullWidth
                  data={[
                    { value: "at_most", label: "At most" },
                    { value: "at_least", label: "At least" },
                  ]}
                  {...form.getInputProps("direction")}
                />
              </Input.Wrapper>
              <NumberInput
                label={`Target${display?.unit ? ` (${display.unit})` : ""}`}
                min={0}
                decimalScale={display?.decimals ?? 1}
                inputMode="decimal"
                {...form.getInputProps("target")}
              />
            </SimpleGrid>
          </>
        )}

        {values.kind === "run" && (
          <>
            <SimpleGrid cols={1}>
              <NumberInput
                label={`Distance (${units.distance})`}
                min={0}
                decimalScale={2}
                inputMode="decimal"
                {...form.getInputProps("distance")}
              />
              <DurationInput label="In (time)" {...form.getInputProps("time")} />
            </SimpleGrid>
            <Group gap={6}>
              {RACE_DISTANCES.slice(0, 4).map((preset) => (
                <Button
                  key={preset.label}
                  size="compact-xs"
                  variant="default"
                  onClick={() =>
                    form.setFieldValue("distance", roundTo(metresToUnit(preset.metres, units.distance), 2))
                  }
                >
                  {preset.label}
                </Button>
              ))}
            </Group>
          </>
        )}

        {values.kind === "lift" && (
          <SimpleGrid cols={2}>
            <Select
              label="Exercise"
              data={liftable}
              searchable
              {...form.getInputProps("exercise_id")}
            />
            <NumberInput
              label={`Estimated 1RM (${units.lifting})`}
              min={0}
              decimalScale={1}
              inputMode="decimal"
              {...form.getInputProps("target")}
            />
          </SimpleGrid>
        )}

        {values.kind === "completion" && (
          <SimpleGrid cols={2}>
            <Select
              label="Race"
              placeholder={raceOptions.length ? "None" : "No races yet"}
              description="Done when you finish it"
              data={raceOptions}
              clearable
              disabled={raceOptions.length === 0}
              {...form.getInputProps("race_id")}
            />
            <TextInput label="Done on" type="date" description="Or mark it by hand" {...form.getInputProps("done_on")} />
          </SimpleGrid>
        )}

        <TextInput
          label="Name"
          placeholder={values.kind === "completion" ? "e.g. Finish an ultra" : "Named after the target if left empty"}
          {...form.getInputProps("title")}
        />
        <SimpleGrid cols={2}>
          <TextInput label="Counting from" type="date" {...form.getInputProps("start_date")} />
          <TextInput label="By" type="date" description="Optional" {...form.getInputProps("target_date")} />
        </SimpleGrid>
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        {goal && (
          <Switch
            label="Archived"
            description="Hidden from your goals; kept for the record"
            {...form.getInputProps("archived", { type: "checkbox" })}
          />
        )}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {goal &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(goal.id, { onSuccess: onDone })}>
                Delete it
              </Button>
              <Button variant="default" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </Group>
          ) : (
            <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          ))}
      </Stack>
    </form>
  );
}
