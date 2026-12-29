import {
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  Input,
  Modal,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  TagsInput,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import { Link } from "react-router";
import type {
  ActivityType,
  PlannedInput,
  PlannedWorkout,
  TrainingPlan,
  WorkoutTemplate,
} from "../../api/client";
import {
  useCreatePlanned,
  useDeletePlanned,
  useUpdatePlanned,
} from "../../api/planning";
import { useUnits } from "../../hooks/useUnits";
import { groupedTypeOptions } from "../../lib/activityTypes";
import { formatDayLabel } from "../../lib/dates";
import {
  describeTarget,
  repeatWeekly,
  TIME_OF_DAY,
  type PlannedDefaults,
} from "../../lib/planning";
import {
  formatDistance,
  formatDuration,
  metresToUnit,
  parseDuration,
  roundTo,
  unitToMetres,
} from "../../lib/units";
import { PlannedStatusBadge } from "./PlannedStatusBadge";

type TimeOfDay = PlannedInput["time_of_day"];

type Values = {
  date: string;
  time_of_day: TimeOfDay;
  type: string;
  template_id: string | null;
  title: string;
  distance: number | string;
  duration: string;
  tags: string[];
  notes: string;
  plan_id: string | null;
  repeat: number | string;
};

const TAG_SUGGESTIONS = ["Easy", "Hard", "Long run", "Tempo", "Intervals", "Hills", "Recovery week", "Taper", "Race"];

/** Add a planned workout (``planned`` null), or edit one and mark it done or skipped. */
export function PlannedFormModal({
  opened,
  planned,
  defaults,
  types,
  templates,
  plans,
  onClose,
}: {
  opened: boolean;
  planned: PlannedWorkout | null;
  defaults: PlannedDefaults;
  types: ActivityType[];
  templates: WorkoutTemplate[];
  plans: TrainingPlan[];
  onClose: () => void;
}) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={planned ? "Planned workout" : defaults.fromSchedule ? "From your weekly schedule" : "Plan a workout"}
    >
      <PlannedForm
        key={planned?.id ?? `new-${defaults.date}-${defaults.type ?? ""}`}
        planned={planned}
        defaults={defaults}
        types={types}
        templates={templates}
        plans={plans}
        onDone={onClose}
      />
    </Modal>
  );
}

function PlannedForm({
  planned,
  defaults,
  types,
  templates,
  plans,
  onDone,
}: {
  planned: PlannedWorkout | null;
  defaults: PlannedDefaults;
  types: ActivityType[];
  templates: WorkoutTemplate[];
  plans: TrainingPlan[];
  onDone: () => void;
}) {
  const units = useUnits();
  const create = useCreatePlanned();
  const update = useUpdatePlanned();
  const remove = useDeletePlanned();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const start = planned ?? defaults;
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      date: start.date,
      time_of_day: start.time_of_day ?? "any",
      type: start.type ?? "run",
      template_id: start.template_id ?? null,
      title: start.title ?? "",
      distance:
        start.target_distance_m != null
          ? roundTo(metresToUnit(start.target_distance_m, units.distance), 2)
          : "",
      duration: start.target_duration_s != null ? formatDuration(start.target_duration_s) : "",
      tags: planned?.tags ?? [],
      notes: start.notes ?? "",
      plan_id: start.plan_id,
      repeat: 1,
    },
    validate: {
      date: (value) => (value ? null : "Pick a date"),
      duration: (value) =>
        !value.trim() || parseDuration(value) !== null ? null : "Use mm:ss or h:mm:ss",
      repeat: (value) => (Number(value) >= 1 && Number(value) <= 52 ? null : "1 to 52 weeks"),
    },
  });
  const values = form.values;
  const type = types.find((t) => t.key === values.type);
  const isStrength = type?.category === "strength";
  const template = templates.find((t) => t.id === values.template_id);
  const error = create.error ?? update.error ?? remove.error;

  function body(v: Values): PlannedInput {
    return {
      date: v.date,
      time_of_day: v.time_of_day,
      type: v.type,
      title: v.title.trim() || null,
      template_id: isStrength ? v.template_id : null,
      target_distance_m:
        type?.has_distance && v.distance !== "" ? unitToMetres(Number(v.distance), units.distance) : null,
      target_duration_s: parseDuration(v.duration),
      tags: v.tags,
      notes: v.notes.trim() || null,
      plan_id: v.plan_id,
    };
  }

  function save(v: Values) {
    if (planned) {
      update.mutate({ id: planned.id, body: body(v) }, { onSuccess: onDone });
    } else {
      // Ids from here make a retried save harmless.
      const items = repeatWeekly(body(v), Number(v.repeat)).map((item) => ({
        ...item,
        id: crypto.randomUUID(),
      }));
      create.mutate(items, { onSuccess: onDone });
    }
  }

  /** Skip a scheduled workout this once: a skipped plan for the day covers the slot. */
  function skipOnce() {
    const values = form.getValues();
    create.mutate([{ ...body(values), id: crypto.randomUUID(), manual_status: "skipped" }], {
      onSuccess: onDone,
    });
  }

  function mark(manual_status: PlannedWorkout["manual_status"]) {
    update.mutate({ id: planned!.id, body: { manual_status } }, { onSuccess: onDone });
  }

  function unlink(item: PlannedWorkout) {
    update.mutate({ id: item.id, body: { activity_id: null } }, { onSuccess: onDone });
  }

  const templateOptions = templates
    .filter((t) => !t.archived || t.id === values.template_id)
    .map((t) => ({ value: t.id, label: t.name }));
  const planOptions = plans
    .filter((p) => !p.archived || p.id === values.plan_id)
    .map((p) => ({ value: p.id, label: p.name }));

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        {planned && (
          <StatusCard
            planned={planned}
            busy={update.isPending}
            onMark={mark}
            onUnlink={() => unlink(planned)}
          />
        )}
        <SimpleGrid cols={2}>
          <TextInput label="Date" type="date" {...form.getInputProps("date")} />
          <Select
            label="Type"
            data={groupedTypeOptions(types, values.type)}
            allowDeselect={false}
            {...form.getInputProps("type")}
          />
        </SimpleGrid>
        <Input.Wrapper label="When">
          <SegmentedControl fullWidth data={TIME_OF_DAY} {...form.getInputProps("time_of_day")} />
        </Input.Wrapper>
        {isStrength && templateOptions.length > 0 && (
          <Select
            label="Template"
            placeholder="None"
            data={templateOptions}
            clearable
            {...form.getInputProps("template_id")}
          />
        )}
        <TextInput
          label="Title"
          placeholder={template?.name ?? type?.name}
          description="Optional, e.g. Tempo or Long run"
          {...form.getInputProps("title")}
        />
        <SimpleGrid cols={type?.has_distance ? 2 : 1}>
          {type?.has_distance && (
            <NumberInput
              label={`Distance (${units.distance})`}
              min={0}
              decimalScale={2}
              inputMode="decimal"
              {...form.getInputProps("distance")}
            />
          )}
          <TextInput
            label="Duration"
            placeholder="h:mm:ss"
            // The iPhone number keypad with "." has no colon: "1.05.00" reads as 1:05:00.
            inputMode="decimal"
            {...form.getInputProps("duration")}
          />
        </SimpleGrid>
        <TagsInput
          label="Tags"
          data={TAG_SUGGESTIONS}
          clearable
          maxTags={20}
          {...form.getInputProps("tags")}
        />
        {planOptions.length > 0 && (
          <Select
            label="Training plan"
            placeholder="None"
            data={planOptions}
            clearable
            {...form.getInputProps("plan_id")}
          />
        )}
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        {!planned && (
          <NumberInput
            label="Repeat weekly"
            description="The number of weeks, on the same day each week"
            min={1}
            max={52}
            allowDecimal={false}
            {...form.getInputProps("repeat")}
          />
        )}
        <Button type="submit" loading={create.isPending || update.isPending}>
          {!planned && Number(values.repeat) > 1 ? `Add ${values.repeat} workouts` : "Save"}
        </Button>
        {!planned && defaults.fromSchedule && (
          <Button variant="default" loading={create.isPending} onClick={skipOnce}>
            Skip this time
          </Button>
        )}
        {planned &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button
                color="red"
                loading={remove.isPending}
                onClick={() => remove.mutate(planned.id, { onSuccess: onDone })}
              >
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

/** What happened to it: the activity that fulfilled it, or buttons to mark it by hand. */
function StatusCard({
  planned,
  busy,
  onMark,
  onUnlink,
}: {
  planned: PlannedWorkout;
  busy: boolean;
  onMark: (status: PlannedWorkout["manual_status"]) => void;
  onUnlink: () => void;
}) {
  const units = useUnits();
  const done = planned.activity;
  const facts = done
    ? [
        done.distance_m != null && formatDistance(done.distance_m, units.distance),
        done.duration_s != null && formatDuration(done.duration_s),
      ].filter(Boolean)
    : [];
  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm" c="dimmed">
            {formatDayLabel(planned.date)}
            {describeTarget(planned, units.distance) && ` · ${describeTarget(planned, units.distance)}`}
          </Text>
          <PlannedStatusBadge status={planned.status} />
        </Group>
        {done ? (
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Text size="sm">
              Done:{" "}
              <Anchor component={Link} to={`/activities/${done.id}`}>
                {done.title || "the logged activity"}
              </Anchor>
              {facts.length > 0 && ` · ${facts.join(" · ")}`}
            </Text>
            <Button size="compact-sm" variant="subtle" loading={busy} onClick={onUnlink}>
              Unlink
            </Button>
          </Group>
        ) : planned.manual_status ? (
          <Button size="compact-sm" variant="default" loading={busy} onClick={() => onMark(null)}>
            {planned.manual_status === "done" ? "Not done after all" : "Not skipped after all"}
          </Button>
        ) : (
          <Group gap="xs" grow>
            <Button size="compact-sm" variant="light" loading={busy} onClick={() => onMark("done")}>
              Mark done
            </Button>
            <Button size="compact-sm" variant="default" loading={busy} onClick={() => onMark("skipped")}>
              Skip
            </Button>
          </Group>
        )}
      </Stack>
    </Card>
  );
}
