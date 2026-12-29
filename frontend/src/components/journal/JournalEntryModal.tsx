import { Alert, Button, Group, Modal, Stack, TextInput, Textarea } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import type { JournalEntry } from "../../api/client";
import { useCreateJournalEntry, useDeleteJournalEntry, useUpdateJournalEntry } from "../../api/journal";
import { todayIso } from "../../lib/dates";

/** Write a journal entry (``entry`` null) or change one. */
export function JournalEntryModal({
  opened,
  entry,
  onClose,
}: {
  opened: boolean;
  entry: JournalEntry | null;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={entry ? "Journal entry" : "New journal entry"}>
      <EntryForm key={entry?.id ?? "new"} entry={entry} onDone={onClose} />
    </Modal>
  );
}

/** Write or change an entry, in a modal or the quick-log sheet. */
export function EntryForm({ entry, onDone }: { entry: JournalEntry | null; onDone: () => void }) {
  const create = useCreateJournalEntry();
  const update = useUpdateJournalEntry();
  const remove = useDeleteJournalEntry();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const form = useForm({
    mode: "controlled",
    initialValues: { date: entry?.date ?? todayIso(), text: entry?.text ?? "" },
    validate: {
      date: (value) => (value ? null : "Pick a date"),
      text: (value) => (value.trim() ? null : "Write something first"),
    },
  });
  const error = create.error ?? update.error ?? remove.error;

  function save(values: { date: string; text: string }) {
    const body = { date: values.date, text: values.text.trim() };
    if (entry) update.mutate({ id: entry.id, body }, { onSuccess: onDone });
    else create.mutate(body, { onSuccess: onDone });
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <TextInput label="Day" type="date" {...form.getInputProps("date")} />
        <Textarea
          label="Entry"
          placeholder="How things are going: sleep, energy, a recovery, how training felt…"
          autosize
          minRows={4}
          data-autofocus
          {...form.getInputProps("text")}
        />
        <Button type="submit" loading={create.isPending || update.isPending}>
          Save
        </Button>
        {entry &&
          (confirmDelete ? (
            <Group gap="xs">
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(entry.id, { onSuccess: onDone })}>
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
