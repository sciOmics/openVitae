import {
  Alert,
  Autocomplete,
  Button,
  Group,
  Input,
  Modal,
  SegmentedControl,
  Select,
  SimpleGrid,
  Slider,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import { useActivities } from "../../api/activities";
import type { Symptom, SymptomInput } from "../../api/client";
import { useCreateSymptom, useDeleteSymptom, useUpdateSymptom } from "../../api/symptoms";
import { todayIso } from "../../lib/dates";
import { BODY_AREAS, SYMPTOM_KINDS } from "../../lib/symptoms";

type Values = {
  kind: SymptomInput["kind"];
  body_area: string;
  rated: boolean;
  severity: number;
  started_on: string;
  resolved_on: string;
  activity_id: string | null;
  notes: string;
};

export type SymptomDefaults = { started_on?: string; activity_id?: string | null };

/** Log a symptom (``symptom`` null) or update one, e.g. when it's over. */
export function SymptomFormModal({
  opened,
  symptom,
  defaults = {},
  areas = [],
  onClose,
}: {
  opened: boolean;
  symptom: Symptom | null;
  defaults?: SymptomDefaults;
  /** Body areas used before, suggested first. */
  areas?: string[];
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={symptom ? "Symptom" : "Log a symptom"}>
      <SymptomForm
        key={symptom?.id ?? `new-${defaults.activity_id ?? ""}`}
        symptom={symptom}
        defaults={defaults}
        areas={areas}
        onDone={onClose}
      />
    </Modal>
  );
}

function SymptomForm({
  symptom,
  defaults,
  areas,
  onDone,
}: {
  symptom: Symptom | null;
  defaults: SymptomDefaults;
  areas: string[];
  onDone: () => void;
}) {
  const create = useCreateSymptom();
  const update = useUpdateSymptom();
  const remove = useDeleteSymptom();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      kind: symptom?.kind ?? "pain",
      body_area: symptom?.body_area ?? "",
      rated: symptom ? symptom.severity !== null : true,
      severity: symptom?.severity ?? 3,
      started_on: symptom?.started_on ?? defaults.started_on ?? todayIso(),
      resolved_on: symptom?.resolved_on ?? "",
      activity_id: symptom?.activity_id ?? defaults.activity_id ?? null,
      notes: symptom?.notes ?? "",
    },
    validate: {
      started_on: (value) => (value ? null : "Pick a date"),
      resolved_on: (value, all) => (value && value < all.started_on ? "It can't be over before it started" : null),
    },
  });
  const values = form.values;
  // Activities from around the start, to tie it to the one it came from.
  const nearby = useActivities(
    values.started_on
      ? { start: shift(values.started_on, -3), end: values.started_on }
      : {},
    Boolean(values.started_on),
  );
  const activityOptions = (nearby.data ?? []).map((a) => ({
    value: a.id,
    label: `${a.title || a.type} · ${a.date}`,
  }));
  const error = create.error ?? update.error ?? remove.error;

  function save(v: Values) {
    const body: SymptomInput = {
      kind: v.kind,
      body_area: v.body_area.trim() || null,
      severity: v.rated ? v.severity : null,
      started_on: v.started_on,
      resolved_on: v.resolved_on || null,
      activity_id: v.activity_id,
      notes: v.notes.trim() || null,
    };
    if (symptom) update.mutate({ id: symptom.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  const suggestions = [...new Set([...areas, ...BODY_AREAS])];
  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <Input.Wrapper label="What">
          <SegmentedControl fullWidth data={SYMPTOM_KINDS} {...form.getInputProps("kind")} />
        </Input.Wrapper>
        {values.kind !== "illness" && values.kind !== "fatigue" && (
          <Autocomplete label="Where" placeholder="e.g. Left knee" data={suggestions} {...form.getInputProps("body_area")} />
        )}
        <Stack gap={4}>
          <Group justify="space-between">
            <Text size="sm" fw={500}>
              How bad{values.rated ? `: ${values.severity} of 10` : ""}
            </Text>
            <Switch size="xs" label="Rate it" {...form.getInputProps("rated", { type: "checkbox" })} />
          </Group>
          {values.rated && (
            <Slider
              min={1}
              max={10}
              step={1}
              marks={[{ value: 1, label: "Barely" }, { value: 10, label: "Worst" }]}
              label={null}
              aria-label="How bad, from 1 to 10"
              mb="md"
              {...form.getInputProps("severity")}
            />
          )}
        </Stack>
        <SimpleGrid cols={2}>
          <TextInput label="Started" type="date" {...form.getInputProps("started_on")} />
          <TextInput label="Over by" type="date" description="Empty while ongoing" {...form.getInputProps("resolved_on")} />
        </SimpleGrid>
        <Select
          label="From an activity"
          placeholder={activityOptions.length ? "None" : "Nothing logged around then"}
          data={activityOptions}
          clearable
          disabled={activityOptions.length === 0 && !values.activity_id}
          {...form.getInputProps("activity_id")}
        />
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {symptom &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(symptom.id, { onSuccess: onDone })}>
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

function shift(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
