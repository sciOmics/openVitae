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
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import type { Metric, SeriesPoint } from "../../api/client";
import {
  useDeleteMeasurement,
  useLogMeasurements,
  useUpdateMeasurement,
} from "../../api/measurements";
import { nowTime, todayIso } from "../../lib/dates";
import { metricDisplay } from "../../lib/metrics";
import { roundTo, type MassUnit } from "../../lib/units";

/** Add a single reading of any metric (resting HR, HRV, waist, …). */
export function AddReadingModal({
  opened,
  onClose,
  metrics,
  initialMetric,
  weightUnit,
}: {
  opened: boolean;
  onClose: () => void;
  metrics: Metric[];
  initialMetric: string;
  weightUnit: MassUnit;
}) {
  const create = useLogMeasurements();
  const form = useForm({
    mode: "controlled",
    initialValues: {
      metric: initialMetric,
      value: "" as number | string,
      date: todayIso(),
      note: "",
    },
    validate: { value: (value) => (value === "" ? "Enter a value" : null) },
  });
  const display = metricDisplay(form.values.metric, weightUnit);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      onExitTransitionEnd={() => {
        form.reset();
        create.reset();
      }}
      title="Add a reading"
    >
      <form
        onSubmit={form.onSubmit((values) =>
          create.mutate(
            {
              readings: [
                {
                  metric: values.metric,
                  value: display.fromDisplay(Number(values.value)),
                  date: values.date,
                  time: values.date === todayIso() ? nowTime() : null,
                  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  note: values.note.trim() || null,
                },
              ],
              label: `${metrics.find((m) => m.key === values.metric)?.name ?? values.metric}: ${values.value} ${display.unit}`,
            },
            {
              onSuccess: ({ kept }) => {
                notifications.show({
                  message: kept ? "Reading saved on this phone: it's sent once you're back online" : "Reading saved",
                });
                onClose();
              },
            },
          ),
        )}
      >
        <Stack>
          {create.isError && <Alert color="red">{create.error.message}</Alert>}
          <Select
            label="What"
            data={metrics.map((m) => ({ value: m.key, label: m.name }))}
            allowDeselect={false}
            {...form.getInputProps("metric")}
          />
          <SimpleGrid cols={2}>
            <NumberInput
              label={`Value (${display.unit})`}
              decimalScale={display.decimals}
              inputMode="decimal"
              data-autofocus
              {...form.getInputProps("value")}
            />
            <TextInput label="Date" type="date" {...form.getInputProps("date")} />
          </SimpleGrid>
          <Textarea label="Note" autosize minRows={1} {...form.getInputProps("note")} />
          <Button type="submit" loading={create.isPending}>
            Save
          </Button>
        </Stack>
      </form>
    </Modal>
  );
}

/** Edit or delete one reading. */
export function EditReadingModal({
  point,
  metric,
  weightUnit,
  onClose,
}: {
  point: SeriesPoint | null;
  metric: Metric;
  weightUnit: MassUnit;
  onClose: () => void;
}) {
  return (
    <Modal opened={point !== null} onClose={onClose} title={`Edit ${metric.name.toLowerCase()}`}>
      {point && (
        <EditReadingForm key={point.id} point={point} metric={metric} weightUnit={weightUnit} onDone={onClose} />
      )}
    </Modal>
  );
}

function EditReadingForm({
  point,
  metric,
  weightUnit,
  onDone,
}: {
  point: SeriesPoint;
  metric: Metric;
  weightUnit: MassUnit;
  onDone: () => void;
}) {
  const update = useUpdateMeasurement();
  const remove = useDeleteMeasurement();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const display = metricDisplay(metric.key, weightUnit);
  const form = useForm({
    mode: "controlled",
    initialValues: {
      value: roundTo(display.toDisplay(point.value), display.decimals) as number | string,
      date: point.date,
    },
    validate: { value: (value) => (value === "" ? "Enter a value" : null) },
  });
  const error = update.error ?? remove.error;

  return (
    <form
      onSubmit={form.onSubmit((values) =>
        update.mutate(
          {
            id: point.id,
            body: { value: display.fromDisplay(Number(values.value)), date: values.date },
          },
          { onSuccess: onDone },
        ),
      )}
    >
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <SimpleGrid cols={2}>
          <NumberInput
            label={`Value (${display.unit})`}
            decimalScale={display.decimals}
            inputMode="decimal"
            {...form.getInputProps("value")}
          />
          <TextInput label="Date" type="date" {...form.getInputProps("date")} />
        </SimpleGrid>
        <Group justify="space-between">
          {confirmDelete ? (
            <Group gap="xs">
              <Button
                color="red"
                loading={remove.isPending}
                onClick={() => remove.mutate(point.id, { onSuccess: onDone })}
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
          )}
          <Button type="submit" loading={update.isPending}>
            Save
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
