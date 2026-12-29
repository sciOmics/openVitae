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
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import type { ActivityType, ScheduleSlot, SlotInput, WorkoutTemplate } from "../../api/client";
import { useCreateSlot, useDeleteSlot, useUpdateSlot } from "../../api/planning";
import { useUnits } from "../../hooks/useUnits";
import { groupedTypeOptions } from "../../lib/activityTypes";
import { weekdayName } from "../../lib/dates";
import { TIME_OF_DAY } from "../../lib/planning";
import {
  formatDuration,
  metresToUnit,
  parseDuration,
  roundTo,
  unitToMetres,
} from "../../lib/units";

type Values = {
  weekday: string;
  time_of_day: SlotInput["time_of_day"];
  type: string;
  /** "rotation:<group>", "template:<id>", or null. */
  workout: string | null;
  title: string;
  distance: number | string;
  duration: string;
  notes: string;
};

/** Rotation groups and templates for this activity type, as Select options. */
function workoutOptions(templates: WorkoutTemplate[], type: string) {
  const usable = templates.filter((t) => !t.archived && t.activity_type === type);
  const groups = new Map<string, string[]>();
  for (const t of usable) {
    if (!t.rotation_group) continue;
    const key = t.rotation_group.toLocaleLowerCase();
    const group = [...groups.keys()].find((g) => g.toLocaleLowerCase() === key) ?? t.rotation_group;
    groups.set(group, [...(groups.get(group) ?? []), t.name]);
  }
  return [
    {
      group: "Rotate through",
      items: [...groups].map(([group, names]) => ({
        value: `rotation:${group}`,
        label: `${group} (${names.join(", ")})`,
      })),
    },
    {
      group: "Always the same",
      items: usable.map((t) => ({ value: `template:${t.id}`, label: t.name })),
    },
  ].filter((section) => section.items.length > 0);
}

/** Add a weekly slot (``slot`` null, on ``weekday``) or edit one. */
export function SlotFormModal({
  opened,
  slot,
  weekday,
  types,
  templates,
  onClose,
}: {
  opened: boolean;
  slot: ScheduleSlot | null;
  weekday: number;
  types: ActivityType[];
  templates: WorkoutTemplate[];
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={slot ? "Weekly workout" : "Add to your week"}>
      <SlotForm
        key={slot?.id ?? `new-${weekday}`}
        slot={slot}
        weekday={weekday}
        types={types}
        templates={templates}
        onDone={onClose}
      />
    </Modal>
  );
}

function SlotForm({
  slot,
  weekday,
  types,
  templates,
  onDone,
}: {
  slot: ScheduleSlot | null;
  weekday: number;
  types: ActivityType[];
  templates: WorkoutTemplate[];
  onDone: () => void;
}) {
  const units = useUnits();
  const create = useCreateSlot();
  const update = useUpdateSlot();
  const remove = useDeleteSlot();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      weekday: String(slot?.weekday ?? weekday),
      time_of_day: slot?.time_of_day ?? "any",
      type: slot?.type ?? "run",
      workout: slot?.rotation_group
        ? `rotation:${slot.rotation_group}`
        : slot?.template_id
          ? `template:${slot.template_id}`
          : null,
      title: slot?.title ?? "",
      distance:
        slot?.target_distance_m != null
          ? roundTo(metresToUnit(slot.target_distance_m, units.distance), 2)
          : "",
      duration: slot?.target_duration_s != null ? formatDuration(slot.target_duration_s) : "",
      notes: slot?.notes ?? "",
    },
    validate: {
      duration: (value) =>
        !value.trim() || parseDuration(value) !== null ? null : "Use mm:ss or h:mm:ss",
    },
  });
  const values = form.values;
  const type = types.find((t) => t.key === values.type);
  const options = workoutOptions(templates, values.type);
  const error = create.error ?? update.error ?? remove.error;

  function save(v: Values) {
    const [kind, ref] = v.workout?.split(/:(.*)/s) ?? [];
    const body: SlotInput = {
      weekday: Number(v.weekday),
      time_of_day: v.time_of_day,
      type: v.type,
      title: v.title.trim() || null,
      template_id: kind === "template" ? ref : null,
      rotation_group: kind === "rotation" ? ref : null,
      target_distance_m:
        type?.has_distance && v.distance !== "" ? unitToMetres(Number(v.distance), units.distance) : null,
      target_duration_s: parseDuration(v.duration),
      notes: v.notes.trim() || null,
    };
    if (slot) update.mutate({ id: slot.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <SimpleGrid cols={2}>
          <Select
            label="Day"
            data={Array.from({ length: 7 }, (_, i) => ({ value: String(i), label: weekdayName(i) }))}
            allowDeselect={false}
            {...form.getInputProps("weekday")}
          />
          <Select
            label="Type"
            data={groupedTypeOptions(types, values.type)}
            allowDeselect={false}
            {...form.getInputProps("type")}
            onChange={(next) => {
              if (!next) return;
              form.setFieldValue("type", next);
              form.setFieldValue("workout", null);
            }}
          />
        </SimpleGrid>
        <Input.Wrapper label="When">
          <SegmentedControl fullWidth data={TIME_OF_DAY} {...form.getInputProps("time_of_day")} />
        </Input.Wrapper>
        {options.length > 0 && (
          <Select
            label="Workout"
            description="A rotation suggests whichever of its templates you did least recently"
            placeholder="None"
            data={options}
            clearable
            {...form.getInputProps("workout")}
          />
        )}
        <TextInput
          label="Title"
          placeholder={type?.name}
          description="Optional, e.g. Easy run or Long run"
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
          <TextInput label="Duration" placeholder="h:mm:ss" inputMode="decimal" {...form.getInputProps("duration")} />
        </SimpleGrid>
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {slot &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button
                color="red"
                loading={remove.isPending}
                onClick={() => remove.mutate(slot.id, { onSuccess: onDone })}
              >
                Remove it
              </Button>
              <Button variant="default" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </Group>
          ) : (
            <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
              Remove from my week
            </Button>
          ))}
      </Stack>
    </form>
  );
}
