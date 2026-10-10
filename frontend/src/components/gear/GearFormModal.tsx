import {
  Alert,
  Button,
  Group,
  Modal,
  MultiSelect,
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
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import type { ActivityType, Gear } from "../../api/client";
import { useCreateGear, useDeleteGear, useMergeGear, useUpdateGear } from "../../api/gear";
import { metresToUnit, roundTo, unitToMetres, type DistanceUnit } from "../../lib/units";

type Kind = Gear["kind"];

type FormValues = {
  kind: Kind;
  name: string;
  brand: string;
  model: string;
  started_on: string;
  retired_on: string;
  initial_distance: number | string;
  retire_at: number | string;
  default_for: string[];
  aliases: string[];
  notes: string;
};

const SHOE_LIFE_KM = 500;

function initialValues(gear: Gear | null, unit: DistanceUnit): FormValues {
  const toUnit = (metres: number) => roundTo(metresToUnit(metres, unit), 1);
  if (!gear) {
    return {
      kind: "shoes",
      name: "",
      brand: "",
      model: "",
      started_on: "",
      retired_on: "",
      initial_distance: "",
      retire_at: toUnit(SHOE_LIFE_KM * 1000),
      default_for: [],
      aliases: [],
      notes: "",
    };
  }
  return {
    kind: gear.kind,
    name: gear.name,
    brand: gear.brand ?? "",
    model: gear.model ?? "",
    started_on: gear.started_on ?? "",
    retired_on: gear.retired_on ?? "",
    initial_distance: gear.initial_distance_m ? toUnit(gear.initial_distance_m) : "",
    retire_at: gear.retire_at_m != null ? toUnit(gear.retire_at_m) : "",
    default_for: gear.default_for,
    aliases: gear.aliases,
    notes: gear.notes ?? "",
  };
}

/** Add or edit gear. Edit mode also offers merging into another item, and deleting. */
export function GearFormModal({
  opened,
  gear,
  allGear,
  types,
  unit,
  onClose,
}: {
  opened: boolean;
  gear: Gear | null;
  allGear: Gear[];
  types: ActivityType[];
  unit: DistanceUnit;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={gear ? `Edit ${gear.name}` : "Add gear"}>
      {/* Remount per item so the form starts from that item's values. */}
      <GearForm key={gear?.id ?? "new"} gear={gear} allGear={allGear} types={types} unit={unit} onDone={onClose} />
    </Modal>
  );
}

function GearForm({
  gear,
  allGear,
  types,
  unit,
  onDone,
}: {
  gear: Gear | null;
  allGear: Gear[];
  types: ActivityType[];
  unit: DistanceUnit;
  onDone: () => void;
}) {
  const create = useCreateGear();
  const update = useUpdateGear();
  const remove = useDeleteGear();
  const merge = useMergeGear();
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm<FormValues>({
    mode: "controlled",
    initialValues: initialValues(gear, unit),
    validate: { name: (value) => (value.trim() ? null : "Give it a name") },
  });

  const error = create.error ?? update.error ?? remove.error ?? merge.error;
  const distanceTypes = types.filter((t) => t.has_distance);
  const otherGear = allGear.filter((g) => g.id !== gear?.id);
  const toMetres = (value: number | string) => (value === "" ? null : unitToMetres(Number(value), unit));

  function save(values: FormValues) {
    const body = {
      kind: values.kind,
      name: values.name.trim(),
      brand: values.brand.trim() || null,
      model: values.model.trim() || null,
      started_on: values.started_on || null,
      retired_on: values.retired_on || null,
      initial_distance_m: toMetres(values.initial_distance) ?? 0,
      retire_at_m: toMetres(values.retire_at),
      default_for: values.default_for,
      aliases: values.aliases,
      notes: values.notes.trim() || null,
    };
    const done = () => {
      notifications.show({ message: `${body.name} saved` });
      onDone();
    };
    if (gear) update.mutate({ id: gear.id, body }, { onSuccess: done });
    else create.mutate(body, { onSuccess: done });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <SegmentedControl
          data={[
            { value: "shoes", label: "Shoes" },
            { value: "bike", label: "Bike" },
            { value: "other", label: "Other" },
          ]}
          {...form.getInputProps("kind")}
        />
        <TextInput label="Name" placeholder="e.g. Daily trainers" {...form.getInputProps("name")} />
        <SimpleGrid cols={2}>
          <TextInput label="Brand" {...form.getInputProps("brand")} />
          <TextInput label="Model" {...form.getInputProps("model")} />
        </SimpleGrid>
        <SimpleGrid cols={2}>
          <TextInput label="In use since" type="date" {...form.getInputProps("started_on")} />
          <TextInput
            label="Retired on"
            type="date"
            description="Empty while in use"
            {...form.getInputProps("retired_on")}
          />
        </SimpleGrid>
        <SimpleGrid cols={2}>
          <NumberInput
            label={`Starting distance (${unit})`}
            description="If it wasn't new"
            min={0}
            decimalScale={1}
            {...form.getInputProps("initial_distance")}
          />
          <NumberInput
            label={`Replace after (${unit})`}
            description="Shoes: usually 500–800 km"
            min={0}
            decimalScale={0}
            {...form.getInputProps("retire_at")}
          />
        </SimpleGrid>
        <MultiSelect
          label="Default for"
          description="Pre-selected when you log these activities"
          data={distanceTypes.map((t) => ({ value: t.key, label: t.name }))}
          {...form.getInputProps("default_for")}
        />
        <TagsInput
          label="Other names"
          description="Names it was logged under before, so imports can match it"
          {...form.getInputProps("aliases")}
        />
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>

        {gear && (
          <Stack gap="xs" mt="md">
            <Text size="sm" fw={500}>
              Duplicate entry?
            </Text>
            <Group align="flex-end" gap="xs">
              <Select
                style={{ flex: 1 }}
                placeholder="Merge into…"
                data={otherGear.map((g) => ({ value: g.id, label: g.name }))}
                value={mergeTarget}
                onChange={setMergeTarget}
                clearable
              />
              <Button
                variant="default"
                disabled={!mergeTarget}
                loading={merge.isPending}
                onClick={() =>
                  merge.mutate(
                    { id: gear.id, into: mergeTarget! },
                    {
                      onSuccess: (merged) => {
                        notifications.show({ message: `Merged into ${merged.name}` });
                        onDone();
                      },
                    },
                  )
                }
              >
                Merge
              </Button>
            </Group>
            <Text size="xs" c="dimmed">
              Moves this item's activities and distance to the other one, then removes this one.
            </Text>
            {confirmDelete ? (
              <Group gap="xs">
                <Button
                  color="red"
                  loading={remove.isPending}
                  onClick={() => remove.mutate(gear.id, { onSuccess: onDone })}
                >
                  Delete it
                </Button>
                <Button variant="default" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </Group>
            ) : (
              <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
                Delete (activities are kept)
              </Button>
            )}
          </Stack>
        )}
      </Stack>
    </form>
  );
}
