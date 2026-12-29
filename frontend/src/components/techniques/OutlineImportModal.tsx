import { Alert, Button, Group, Modal, ScrollArea, Select, Stack, Text, Textarea } from "@mantine/core";
import { useMemo, useState } from "react";
import { useActivityTypes } from "../../api/activities";
import type { OutlineEntry } from "../../api/client";
import { useAddOutline } from "../../api/techniques";
import { martialArtsOptions } from "../../lib/activityTypes";
import { parseOutline } from "../../lib/techniques";
import { LevelBadge } from "./TechniqueBits";

const EXAMPLE = `Side Control Top:
[BASIC]
Americana
Kimura
Arm Triangle [INTERMEDIATE]
Mount Bottom:
Knee-Elbow Escape: knee to elbow, hip out, recover guard
https://www.youtube.com/…`;

function Preview({ entries, depth = 0 }: { entries: OutlineEntry[]; depth?: number }) {
  return entries.map((entry, index) => (
    <div key={`${entry.name}-${index}`} style={{ paddingLeft: depth * 16 }}>
      <Group gap={6} wrap="nowrap">
        <Text size="sm" fw={depth === 0 ? 600 : 400} truncate>
          {entry.name}
        </Text>
        <LevelBadge level={entry.level} />
        {entry.notes && (
          <Text size="xs" c="dimmed" truncate>
            {entry.notes}
          </Text>
        )}
      </Group>
      {entry.children && <Preview entries={entry.children} depth={depth + 1} />}
    </div>
  ));
}

/** Paste notes kept elsewhere; the preview shows how they'll be read before anything is added. */
export function OutlineImportModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const types = useActivityTypes();
  const add = useAddOutline();
  const [text, setText] = useState("");
  const [discipline, setDiscipline] = useState("bjj");
  const parsed = useMemo(() => parseOutline(text), [text]);

  function close() {
    setText("");
    add.reset();
    onClose();
  }

  return (
    <Modal opened={opened} onClose={close} title="Paste notes" size="lg">
      {add.isSuccess ? (
        <Stack>
          <Text>
            Added {add.data.added} {add.data.added === 1 ? "entry" : "entries"}
            {add.data.existing > 0 && `; ${add.data.existing} were in the library already and were kept as they were`}.
          </Text>
          <Button onClick={close}>Done</Button>
        </Stack>
      ) : (
        <Stack>
          <Text size="sm" c="dimmed">
            A line ending in “:” is a heading, and the lines after it go under it (indent to nest
            deeper). [BASIC], [INTERMEDIATE] or [ADVANCED] sets the level, on its own line for
            everything under a heading. “Name: description” keeps the description as notes, and a
            link on its own line goes with the entry above it.
          </Text>
          <Textarea
            label="Notes"
            placeholder={EXAMPLE}
            autosize
            minRows={6}
            maxRows={14}
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            data-autofocus
          />
          <Select
            label="Discipline"
            data={martialArtsOptions(types.data ?? [], discipline)}
            value={discipline}
            onChange={(value) => value && setDiscipline(value)}
            allowDeselect={false}
          />
          {parsed.count > 0 && (
            <div>
              <Text size="sm" fw={500} mb={4}>
                {parsed.count} {parsed.count === 1 ? "entry" : "entries"}
              </Text>
              <ScrollArea.Autosize mah={260} type="auto" aria-label="How the notes are read">
                <Preview entries={parsed.entries} />
              </ScrollArea.Autosize>
            </div>
          )}
          {add.error && <Alert color="red">{add.error.message}</Alert>}
          <Button
            disabled={parsed.count === 0}
            loading={add.isPending}
            onClick={() => add.mutate({ discipline, entries: parsed.entries })}
          >
            {parsed.count > 0 ? `Add ${parsed.count} ${parsed.count === 1 ? "entry" : "entries"}` : "Add"}
          </Button>
        </Stack>
      )}
    </Modal>
  );
}
