import { Anchor, Alert, Button, Card, Group, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDownload } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import type { RecordingFile } from "../../api/client";
import { useActivityFiles, useSeparateRecording } from "../../api/recordings";

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Undo a match between a recording and an activity logged before it. */
function Separate({ file }: { file: RecordingFile }) {
  const separate = useSeparateRecording();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button size="compact-xs" variant="subtle" onClick={() => setAsking(true)}>
        Separate
      </Button>
    );
  }
  return (
    <Stack gap={6}>
      <Text size="xs">
        This recording was matched with an activity that was already here. Separating makes it
        an activity of its own, and this one goes back to what it was before.
      </Text>
      {separate.isError && <Alert color="red">{separate.error.message}</Alert>}
      <Group gap="xs">
        <Button
          size="xs"
          loading={separate.isPending}
          onClick={async () => {
            // Awaited rather than an onSuccess callback: once separated, the file leaves this
            // activity and this component goes with it, which would drop the callback.
            const result = await separate.mutateAsync(file.id).catch(() => null);
            if (!result) return; // the error shows above while this is still on screen
            notifications.show({
              message: (
                <>
                  Separated.{" "}
                  <Anchor component={Link} to={`/activities/${result.separated.id}`} inherit>
                    Open the recording
                  </Anchor>
                </>
              ),
            });
          }}
        >
          Separate them
        </Button>
        <Button size="xs" variant="default" onClick={() => setAsking(false)}>
          Keep together
        </Button>
      </Group>
    </Stack>
  );
}

/** The device it was recorded with, and the original files, which can be downloaded again. */
export function RecordingFilesCard({
  activityId,
  device,
}: {
  activityId: string;
  device: string | null;
}) {
  const files = useActivityFiles(activityId);
  if (!files.data?.length && !device) return null;
  return (
    <Card withBorder padding="sm">
      <Stack gap={6}>
        <Text fw={600}>Recording</Text>
        {device && <Text size="sm">Recorded with {device}</Text>}
        {files.data?.map((file) => (
          <Stack key={file.id} gap={4}>
            <Group gap="xs" wrap="nowrap">
              <IconDownload size={16} style={{ flexShrink: 0 }} />
              <Anchor
                href={`/api/v1/activity-files/${file.id}`}
                download={file.original_name}
                size="sm"
                truncate
              >
                {file.original_name}
              </Anchor>
              <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {file.kind.toUpperCase()} · {formatSize(file.size_bytes)}
              </Text>
            </Group>
            {file.matched && <Separate file={file} />}
          </Stack>
        ))}
      </Stack>
    </Card>
  );
}
