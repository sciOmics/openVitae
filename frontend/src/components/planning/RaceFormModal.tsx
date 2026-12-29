import {
  Alert,
  Button,
  Group,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import { useActivities } from "../../api/activities";
import type { Race, RaceInput } from "../../api/client";
import { useCreateRace, useDeleteRace, useUpdateRace } from "../../api/planning";
import { useUnits } from "../../hooks/useUnits";
import { RACE_DISTANCES, RACE_KINDS, RACE_STATUSES } from "../../lib/planning";
import {
  formatDistance,
  formatDuration,
  metresToUnit,
  parseDuration,
  roundTo,
  unitToMetres,
} from "../../lib/units";

type Values = {
  name: string;
  date: string;
  distance: number | string;
  kind: RaceInput["kind"];
  status: RaceInput["status"];
  location: string;
  url: string;
  goal: string;
  result: string;
  activity_id: string | null;
  notes: string;
};

const durationRule = (value: string) =>
  !value.trim() || parseDuration(value) !== null ? null : "Use h:mm:ss";

/** Add a race (``race`` null) or edit one, including its result. */
export function RaceFormModal({
  opened,
  race,
  onClose,
}: {
  opened: boolean;
  race: Race | null;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={race ? `Edit ${race.name}` : "Add race"}>
      <RaceForm key={race?.id ?? "new"} race={race} onDone={onClose} />
    </Modal>
  );
}

function RaceForm({ race, onDone }: { race: Race | null; onDone: () => void }) {
  const units = useUnits();
  const create = useCreateRace();
  const update = useUpdateRace();
  const remove = useDeleteRace();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      name: race?.name ?? "",
      date: race?.date ?? "",
      distance: race?.distance_m != null ? roundTo(metresToUnit(race.distance_m, units.distance), 2) : "",
      kind: race?.kind ?? "road",
      status: race?.status ?? "registered",
      location: race?.location ?? "",
      url: race?.url ?? "",
      goal: race?.goal_time_s != null ? formatDuration(race.goal_time_s) : "",
      result: race?.result_time_s != null ? formatDuration(race.result_time_s) : "",
      activity_id: race?.activity_id ?? null,
      notes: race?.notes ?? "",
    },
    validate: {
      name: (value) => (value.trim() ? null : "Give it a name"),
      date: (value) => (value ? null : "Pick a date"),
      goal: durationRule,
      result: durationRule,
      url: (value) => (!value.trim() || /^https?:\/\//.test(value.trim()) ? null : "Start with https://"),
    },
  });
  const values = form.values;
  const finished = values.status === "completed" || values.status === "did_not_finish";
  const raceDay = useActivities(
    { start: values.date, end: values.date },
    finished && Boolean(values.date),
  );
  const activityOptions =
    finished && values.date && raceDay.data
      ? raceDay.data.map((a) => ({
          value: a.id,
          label: [a.title || a.type, a.distance_m != null && formatDistance(a.distance_m, units.distance)]
            .filter(Boolean)
            .join(" · "),
        }))
      : [];
  const error = create.error ?? update.error ?? remove.error;

  function save(v: Values) {
    const body = {
      name: v.name.trim(),
      date: v.date,
      distance_m: v.distance === "" ? null : unitToMetres(Number(v.distance), units.distance),
      kind: v.kind,
      status: v.status,
      location: v.location.trim() || null,
      url: v.url.trim() || null,
      goal_time_s: parseDuration(v.goal),
      result_time_s: finished ? parseDuration(v.result) : null,
      activity_id: finished ? v.activity_id : null,
      notes: v.notes.trim() || null,
    };
    if (race) update.mutate({ id: race.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <TextInput label="Name" placeholder="e.g. City Marathon" data-autofocus {...form.getInputProps("name")} />
        <SimpleGrid cols={2}>
          <TextInput label="Date" type="date" {...form.getInputProps("date")} />
          <NumberInput
            label={`Distance (${units.distance})`}
            min={0}
            decimalScale={2}
            inputMode="decimal"
            {...form.getInputProps("distance")}
          />
        </SimpleGrid>
        <Group gap={6}>
          {RACE_DISTANCES.map((preset) => (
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
        <SimpleGrid cols={2}>
          <Select label="Kind" data={RACE_KINDS} allowDeselect={false} {...form.getInputProps("kind")} />
          <Select
            label="Status"
            data={RACE_STATUSES.map(({ value, label }) => ({ value, label }))}
            allowDeselect={false}
            {...form.getInputProps("status")}
          />
        </SimpleGrid>
        <TextInput label="Location" {...form.getInputProps("location")} />
        <TextInput label="Website" placeholder="https://" inputMode="url" {...form.getInputProps("url")} />
        <SimpleGrid cols={finished ? 2 : 1}>
          <TextInput label="Goal time" placeholder="h:mm:ss" inputMode="decimal" {...form.getInputProps("goal")} />
          {finished && <TextInput label="Finish time" placeholder="h:mm:ss" inputMode="decimal" {...form.getInputProps("result")} />}
        </SimpleGrid>
        {finished && (
          <Select
            label="Logged activity"
            placeholder={activityOptions.length ? "None" : "Nothing logged on race day"}
            data={activityOptions}
            clearable
            disabled={activityOptions.length === 0}
            {...form.getInputProps("activity_id")}
          />
        )}
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {race &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(race.id, { onSuccess: onDone })}>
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
