import {
  Alert,
  Autocomplete,
  Button,
  Group,
  Input,
  Modal,
  NumberInput,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { IconBarcode } from "@tabler/icons-react";
import { useState } from "react";
import type { Supplement, SupplementInput } from "../../api/client";
import { useReadSupplementLabel } from "../../api/coach";
import {
  useCreateSupplement,
  useDeleteSupplement,
  useSupplementBarcode,
  useUpdateSupplement,
} from "../../api/supplements";
import { canScan } from "../../lib/barcode";
import { COMMON_UNITS, SCHEDULES } from "../../lib/supplements";
import { PhotoButton } from "../coach/PhotoButton";
import { BarcodeScanner } from "../food/BarcodeScanner";

type Values = {
  name: string;
  dose: number | string;
  unit: string;
  schedule: "daily" | "training_days" | "as_needed";
  protein_g: number | string;
  calories: number | string;
  notes: string;
  archived: boolean;
  barcode: string;
};

const optional = (value: number | string) => (value === "" ? null : Number(value));
const BARCODE = /^\d{6,14}$/;

/** Add a supplement (``supplement`` null), perhaps filled in from a barcode (``draft``, with a
 * ``note`` on where it came from), or edit one. */
export function SupplementFormModal({
  opened,
  supplement,
  draft = null,
  note = null,
  onClose,
}: {
  opened: boolean;
  supplement: Supplement | null;
  draft?: Partial<SupplementInput> | null;
  note?: string | null;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={supplement ? `Edit ${supplement.name}` : "Add supplement"}>
      <SupplementForm
        key={supplement?.id ?? draft?.barcode ?? "new"}
        supplement={supplement}
        draft={draft}
        note={note}
        onDone={onClose}
      />
    </Modal>
  );
}

function SupplementForm({
  supplement,
  draft,
  note: initialNote,
  onDone,
}: {
  supplement: Supplement | null;
  draft: Partial<SupplementInput> | null;
  note: string | null;
  onDone: () => void;
}) {
  const create = useCreateSupplement();
  const update = useUpdateSupplement();
  const remove = useDeleteSupplement();
  const lookup = useSupplementBarcode();
  const label = useReadSupplementLabel();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState(initialNote);
  const start = supplement ?? draft;
  const form = useForm<Values>({
    mode: "controlled",
    initialValues: {
      name: start?.name ?? "",
      dose: start?.dose ?? "",
      unit: start?.unit ?? "g",
      schedule: start?.schedule ?? "daily",
      protein_g: start?.protein_g ?? "",
      calories: start?.calories ?? "",
      notes: start?.notes ?? "",
      archived: start?.archived ?? false,
      barcode: start?.barcode ?? "",
    },
    validate: {
      name: (value) => (value.trim() ? null : "Give it a name"),
      dose: (value) => (value === "" || Number(value) <= 0 ? "Enter the usual amount" : null),
      unit: (value) => (value.trim() ? null : "Enter a unit"),
      barcode: (value) => (value === "" || BARCODE.test(value) ? null : "6 to 14 digits"),
    },
  });
  const error = create.error ?? update.error ?? remove.error ?? lookup.error ?? label.error;

  // The label read by the coach's model, to check.
  function readLabel(photo: Blob) {
    lookup.reset();
    setNote(null);
    label.mutate(photo, {
      onSuccess: (found) => {
        form.setValues({
          name: found.name,
          dose: found.dose,
          unit: found.unit,
          protein_g: found.protein_g ?? "",
          calories: found.calories ?? "",
        });
        setNote("Read from the label by your coach's model: check it before saving.");
      },
    });
  }

  // Yours already, or filled in from Open Food Facts to check.
  function lookUp(barcode: string) {
    setScanning(false);
    form.setFieldValue("barcode", barcode);
    setNote(null);
    label.reset();
    lookup.mutate(barcode, {
      onSuccess: ({ supplement: mine, found }) => {
        if (mine) setNote(`That's ${mine.name}, among your supplements already.`);
        else if (found) {
          form.setValues({
            name: found.name,
            dose: found.dose,
            unit: found.unit,
            protein_g: found.protein_g ?? "",
            calories: found.calories ?? "",
            barcode,
          });
          setNote("From Open Food Facts: check it against the label before saving.");
        }
      },
    });
  }

  function save(values: Values) {
    const body = {
      name: values.name.trim(),
      dose: Number(values.dose),
      unit: values.unit.trim(),
      schedule: values.schedule,
      protein_g: optional(values.protein_g),
      calories: optional(values.calories),
      notes: values.notes.trim() || null,
      archived: values.archived,
      barcode: values.barcode || null,
    };
    if (supplement) update.mutate({ id: supplement.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        {note && (
          <Text size="sm" c="dimmed">
            {note}
          </Text>
        )}
        <TextInput label="Name" placeholder="e.g. Creatine" data-autofocus {...form.getInputProps("name")} />
        <SimpleGrid cols={2}>
          <NumberInput label="Usual dose" min={0} decimalScale={2} inputMode="decimal" {...form.getInputProps("dose")} />
          <Autocomplete label="Unit" data={COMMON_UNITS} {...form.getInputProps("unit")} />
        </SimpleGrid>
        <Input.Wrapper label="When">
          <SegmentedControl fullWidth data={SCHEDULES} {...form.getInputProps("schedule")} />
        </Input.Wrapper>
        <SimpleGrid cols={2}>
          <NumberInput
            label="Protein per dose (g)"
            description="Optional, e.g. for shakes"
            min={0}
            decimalScale={1}
            {...form.getInputProps("protein_g")}
          />
          <NumberInput
            label="Calories per dose"
            description="Optional"
            min={0}
            decimalScale={0}
            {...form.getInputProps("calories")}
          />
        </SimpleGrid>
        <Group gap="xs" align="flex-end" wrap="nowrap">
          <TextInput
            label="Barcode"
            inputMode="numeric"
            style={{ flex: 1 }}
            {...form.getInputProps("barcode")}
            onChange={(e) => form.setFieldValue("barcode", e.currentTarget.value.replace(/\D/g, ""))}
          />
          {!supplement && (
            <Button
              variant="default"
              loading={lookup.isPending}
              disabled={!BARCODE.test(form.values.barcode)}
              onClick={() => lookUp(form.values.barcode)}
            >
              Look up
            </Button>
          )}
          {!supplement && canScan() && (
            <Button
              variant="default"
              leftSection={<IconBarcode size={16} />}
              onClick={() => setScanning(true)}
            >
              Scan
            </Button>
          )}
        </Group>
        <Text size="xs" c="dimmed" mt={-8}>
          Optional. Scanning it from the home checklist logs it.
        </Text>
        {!supplement && <PhotoButton label="Read the label" loading={label.isPending} onPhoto={readLabel} />}
        <Textarea label="Notes" autosize minRows={1} {...form.getInputProps("notes")} />
        {supplement && (
          <Switch
            label="Archived"
            description="Hidden from the daily checklist; its history is kept"
            {...form.getInputProps("archived", { type: "checkbox" })}
          />
        )}
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {supplement &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(supplement.id, { onSuccess: onDone })}>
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
      <BarcodeScanner opened={scanning} onCode={lookUp} onClose={() => setScanning(false)} />
    </form>
  );
}
