import { Anchor, Card, Group, Stack, Text } from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import { useActivityFiles } from "../../api/recordings";

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
          <Group key={file.id} gap="xs" wrap="nowrap">
            <IconDownload size={16} style={{ flexShrink: 0 }} />
            <Anchor href={`/api/v1/activity-files/${file.id}`} download={file.original_name} size="sm" truncate>
              {file.original_name}
            </Anchor>
            <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
              {file.kind.toUpperCase()} · {formatSize(file.size_bytes)}
            </Text>
          </Group>
        ))}
      </Stack>
    </Card>
  );
}
