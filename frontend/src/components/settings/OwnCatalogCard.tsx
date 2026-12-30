import {
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  Group,
  Input,
  Modal,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { useActivityTypes } from "../../api/activities";
import {
  useCreateActivityType,
  useCreateMetric,
  useDeleteActivityType,
  useDeleteMetric,
  useUpdateActivityType,
  useUpdateMetric,
} from "../../api/catalog";
import type { ActivityType, Metric } from "../../api/client";
import { useMetrics } from "../../api/measurements";
import { CATEGORY_LABELS, type Category } from "../../lib/activityTypes";
import { CardTitle } from "./CardTitle";

const METRIC_CATEGORIES = [
  { value: "body", label: "Body" },
  { value: "heart", label: "Heart" },
  { value: "sleep", label: "Sleep" },
  { value: "other", label: "Other" },
];

function DeleteOrKeep({ busy, onDelete }: { busy: boolean; onDelete: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return confirm ? (
    <Group gap="xs">
      <Button color="red" loading={busy} onClick={onDelete}>
        Delete it
      </Button>
      <Button variant="default" onClick={() => setConfirm(false)}>
        Keep
      </Button>
    </Group>
  ) : (
    <Button variant="subtle" color="red" onClick={() => setConfirm(true)}>
      Delete
    </Button>
  );
}

function TypeForm({ type, onDone }: { type: ActivityType | null; onDone: () => void }) {
  const create = useCreateActivityType();
  const update = useUpdateActivityType();
  const remove = useDeleteActivityType();
  const form = useForm({
    mode: "controlled",
    initialValues: {
      name: type?.name ?? "",
      category: (type?.category ?? "other") as Category,
      has_distance: type?.has_distance ?? false,
      archived: type?.archived ?? false,
    },
    validate: { name: (value: string) => (value.trim() ? null : "Give it a name") },
  });
  const error = create.error ?? update.error ?? remove.error;
  function save(values: typeof form.values) {
    const body = { ...values, name: values.name.trim() };
    if (type) update.mutate({ key: type.key, body }, { onSuccess: onDone });
    else create.mutate({ name: body.name, category: body.category, has_distance: body.has_distance }, { onSuccess: onDone });
  }
  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <TextInput label="Name" placeholder="e.g. Rock climbing" data-autofocus {...form.getInputProps("name")} />
        <Select
          label="Kind"
          data={(Object.keys(CATEGORY_LABELS) as Category[]).map((value) => ({ value, label: CATEGORY_LABELS[value] }))}
          allowDeselect={false}
          {...form.getInputProps("category")}
        />
        <Switch label="Has a distance" description="Shows distance and pace when logging it" {...form.getInputProps("has_distance", { type: "checkbox" })} />
        {type && <Switch label="Archived" description="Hidden when picking a type; what was logged keeps it" {...form.getInputProps("archived", { type: "checkbox" })} />}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {type && <DeleteOrKeep busy={remove.isPending} onDelete={() => remove.mutate(type.key, { onSuccess: onDone })} />}
      </Stack>
    </form>
  );
}

function MetricForm({ metric, onDone }: { metric: Metric | null; onDone: () => void }) {
  const create = useCreateMetric();
  const update = useUpdateMetric();
  const remove = useDeleteMetric();
  const form = useForm({
    mode: "controlled",
    initialValues: {
      name: metric?.name ?? "",
      unit: metric?.unit ?? "",
      category: (metric?.category ?? "other") as Metric["category"],
      better: (metric?.better ?? "none") as Metric["better"],
      decimals: metric?.decimals ?? 1,
      min_value: (metric?.min_value ?? "") as number | string,
      max_value: (metric?.max_value ?? "") as number | string,
      archived: metric?.archived ?? false,
    },
    validate: {
      name: (value: string) => (value.trim() ? null : "Give it a name"),
      unit: (value: string) => (value.trim() ? null : "Enter its unit, e.g. mmHg"),
      min_value: (value: number | string) => (value === "" ? "Enter the lowest sensible reading" : null),
      max_value: (value: number | string, all: { min_value: number | string }) =>
        value === "" ? "Enter the highest sensible reading" : Number(value) <= Number(all.min_value) ? "Must be above the lowest" : null,
    },
  });
  const error = create.error ?? update.error ?? remove.error;
  function save(values: typeof form.values) {
    const body = {
      name: values.name.trim(),
      unit: values.unit.trim(),
      category: values.category,
      better: values.better,
      decimals: Number(values.decimals),
      min_value: Number(values.min_value),
      max_value: Number(values.max_value),
    };
    if (metric) update.mutate({ key: metric.key, body: { ...body, archived: values.archived } }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }
  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <SimpleGrid cols={2}>
          <TextInput label="Name" placeholder="e.g. Ferritin" data-autofocus {...form.getInputProps("name")} />
          <TextInput label="Unit" placeholder="e.g. ng/mL" {...form.getInputProps("unit")} />
        </SimpleGrid>
        <SimpleGrid cols={2}>
          <Select label="Group" data={METRIC_CATEGORIES} allowDeselect={false} {...form.getInputProps("category")} />
          <NumberInput label="Decimals" min={0} max={3} allowDecimal={false} {...form.getInputProps("decimals")} />
        </SimpleGrid>
        <Input.Wrapper label="Better when it goes" description="Colours its changes">
          <SegmentedControl
            fullWidth
            data={[
              { value: "down", label: "Down" },
              { value: "none", label: "Either way" },
              { value: "up", label: "Up" },
            ]}
            {...form.getInputProps("better")}
          />
        </Input.Wrapper>
        <SimpleGrid cols={2}>
          <NumberInput label="Lowest reading" description="Below this is a typo" {...form.getInputProps("min_value")} />
          <NumberInput label="Highest reading" description="Above this is a typo" {...form.getInputProps("max_value")} />
        </SimpleGrid>
        {metric && <Switch label="Archived" description="Hidden from the Body page; readings are kept" {...form.getInputProps("archived", { type: "checkbox" })} />}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {metric && <DeleteOrKeep busy={remove.isPending} onDelete={() => remove.mutate(metric.key, { onSuccess: onDone })} />}
      </Stack>
    </form>
  );
}

type Editing =
  | { kind: "type"; item: ActivityType | null }
  | { kind: "metric"; item: Metric | null };

/** Activity types and measurements of your own, beside the built-in ones. */
export function OwnCatalogCard() {
  const types = useActivityTypes();
  const metrics = useMetrics();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [opened, setOpened] = useState(false);
  const ownTypes = (types.data ?? []).filter((t) => t.custom);
  const ownMetrics = (metrics.data ?? []).filter((m) => m.custom);
  const open = (next: Editing) => {
    setEditing(next);
    setOpened(true);
  };

  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle>Your own activity types and measurements</CardTitle>
        <Text size="sm" c="dimmed">
          For anything the built-in lists don't cover, like rock climbing or a blood test result.
        </Text>
        {[
          { title: "Activity types", items: ownTypes, add: () => open({ kind: "type", item: null }) },
          { title: "Measurements", items: ownMetrics, add: () => open({ kind: "metric", item: null }) },
        ].map((section) => (
          <Stack key={section.title} gap={4}>
            <Group justify="space-between">
              <Text size="sm" fw={600}>
                {section.title}
              </Text>
              <Button size="compact-sm" variant="subtle" leftSection={<IconPlus size={14} />} onClick={section.add}>
                Add
              </Button>
            </Group>
            {section.items.length === 0 && (
              <Text size="sm" c="dimmed">
                None yet.
              </Text>
            )}
            {section.items.map((item, index) => (
              <div key={item.key}>
                {index > 0 && <Divider />}
                <UnstyledButton
                  display="block"
                  w="100%"
                  py={6}
                  onClick={() =>
                    "unit" in item ? open({ kind: "metric", item }) : open({ kind: "type", item: item as ActivityType })
                  }
                >
                  <Group justify="space-between" wrap="nowrap">
                    <Text size="sm" c={item.archived ? "dimmed" : undefined}>
                      {item.name}
                      <Text span c="dimmed">
                        {"unit" in item
                          ? ` · ${item.unit}, ${item.min_value} to ${item.max_value}`
                          : ` · ${CATEGORY_LABELS[item.category]}${item.has_distance ? ", with distance" : ""}`}
                      </Text>
                    </Text>
                    {item.archived && (
                      <Badge variant="light" color="gray">
                        Archived
                      </Badge>
                    )}
                  </Group>
                </UnstyledButton>
              </div>
            ))}
          </Stack>
        ))}
      </Stack>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title={
          editing?.kind === "metric"
            ? editing.item
              ? `Edit ${editing.item.name}`
              : "New measurement"
            : editing?.item
              ? `Edit ${editing.item.name}`
              : "New activity type"
        }
      >
        {editing?.kind === "type" && <TypeForm key={editing.item?.key ?? "new-type"} type={editing.item} onDone={() => setOpened(false)} />}
        {editing?.kind === "metric" && <MetricForm key={editing.item?.key ?? "new-metric"} metric={editing.item} onDone={() => setOpened(false)} />}
      </Modal>
    </Card>
  );
}
