import {
  Alert,
  Anchor,
  Badge,
  Button,
  FileButton,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Text,
} from "@mantine/core";
import { IconUpload } from "@tabler/icons-react";
import { useRef } from "react";
import { Link } from "react-router";
import { useActivityTypes } from "../../api/activities";
import type { FileOutcome } from "../../api/client";
import { useUploadRecordings } from "../../api/recordings";
import { formatDayLabel } from "../../lib/dates";
import { OUTCOME_BADGES, outcomeNote, summarizeOutcomes } from "../../lib/recordings";

function OutcomeRow({ outcome, typeName }: { outcome: FileOutcome; typeName?: string }) {
  const badge = OUTCOME_BADGES[outcome.status];
  const note = outcomeNote(outcome);
  return (
    <Stack gap={0}>
      <Group gap="xs" wrap="nowrap">
        <Badge color={badge.color} variant="light" style={{ flexShrink: 0 }}>
          {badge.label}
        </Badge>
        <Text size="sm" truncate>
          {outcome.name}
        </Text>
      </Group>
      {outcome.activity_id && outcome.date && (
        <Anchor component={Link} to={`/activities/${outcome.activity_id}`} size="sm">
          {[formatDayLabel(outcome.date), typeName].filter(Boolean).join(" · ")}
        </Anchor>
      )}
      {note && (
        <Text size="xs" c={outcome.status === "failed" ? "red" : "dimmed"}>
          {note}
        </Text>
      )}
    </Stack>
  );
}

/** Upload recordings from a watch, phone or another app, and show what became of each. */
export function ImportFilesModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const upload = useUploadRecordings();
  const types = useActivityTypes();
  const resetRef = useRef<() => void>(null);
  const typeNames = new Map(types.data?.map((t) => [t.key, t.name]));

  function choose(files: File[]) {
    if (files.length > 0) upload.mutate(files, { onSettled: () => resetRef.current?.() });
  }

  function close() {
    upload.reset();
    onClose();
  }

  return (
    <Modal opened={opened} onClose={close} title="Import recordings">
      <Stack>
        <Text size="sm" c="dimmed">
          FIT, GPX or TCX files from your watch, phone or another app, or a .zip of them. Each
          becomes a new activity, or fills in the measurements of one you already logged by hand
          (your notes, effort and gear stay as they are).
        </Text>
        {/* No file-type filter: phones grey out .fit files they don't recognise. */}
        <FileButton multiple onChange={choose} resetRef={resetRef}>
          {(props) => (
            <Button {...props} leftSection={<IconUpload size={18} />} loading={upload.isPending}>
              Choose files
            </Button>
          )}
        </FileButton>
        {upload.isError && <Alert color="red">{upload.error.message}</Alert>}
        {upload.data && (
          <Stack gap="xs">
            <Text fw={500}>{summarizeOutcomes(upload.data.outcomes)}</Text>
            <ScrollArea.Autosize mah={320} type="auto">
              <Stack gap="sm">
                {upload.data.outcomes.map((outcome, index) => (
                  <OutcomeRow
                    key={`${outcome.name}-${index}`}
                    outcome={outcome}
                    typeName={outcome.type ? typeNames.get(outcome.type) : undefined}
                  />
                ))}
              </Stack>
            </ScrollArea.Autosize>
          </Stack>
        )}
        <Text size="xs" c="dimmed">
          For a large export (such as a whole account from Garmin Connect), put the .zip in the
          import folder on your server instead; it's imported in the background.
        </Text>
      </Stack>
    </Modal>
  );
}
