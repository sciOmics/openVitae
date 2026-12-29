import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import { IconCloudOff } from "@tabler/icons-react";
import { useAuthStatus } from "../api/auth";
import { useExercises, useTemplates } from "../api/strength";
import { useRecentFoods } from "../api/food";
import { useOnline } from "../hooks/useOnline";
import { useOutbox } from "../hooks/useOutbox";
import { STARTED_AT } from "../lib/offlineCache";
import { changes, discard, isWaiting } from "../lib/outbox";

/** Fetches, and so keeps on this device, what logging without a connection needs, whichever
 * screens were opened: templates and exercises to start a workout, recent foods to log one. */
export function KeepForOffline() {
  useTemplates();
  useExercises();
  useRecentFoods();
  return null;
}

/**
 * Says when what's shown is what's kept on this device, what's waiting to be sent, and what the
 * server refused of it (with a way to let it go).
 */
export function OfflineBanner({ userId }: { userId: string }) {
  const online = useOnline();
  const status = useAuthStatus();
  // A failed check, or an answer from the kept copy: the server can't be reached.
  const unreachable = status.isError || status.dataUpdatedAt < STARTED_AT;
  const outbox = useOutbox(userId);
  const waiting = outbox.filter(isWaiting);
  const refused = outbox.filter((entry) => entry.refused);
  if (online && !unreachable && waiting.length === 0 && refused.length === 0) return null;

  const shown = waiting.slice(0, 3).map((entry) => entry.label);
  return (
    <Stack gap="xs" mb="md">
      {(!online || unreachable) && (
        <Alert color="gray" icon={<IconCloudOff size={18} />} p="xs">
          <Text size="sm">
            {online ? "Can't reach the openVitae server" : "Offline"}: you're seeing what's kept on
            this phone, and what you log is sent once you're back online.
          </Text>
        </Alert>
      )}
      {waiting.length > 0 && (
        <Alert color="blue" p="xs">
          <Text size="sm">
            {changes(waiting.length)} waiting to be sent: {shown.join("; ")}
            {waiting.length > shown.length && "…"}
          </Text>
        </Alert>
      )}
      {refused.length > 0 && (
        <Alert color="red" p="xs" title="Not saved: the server refused these">
          <Stack gap={4}>
            {refused.map((entry) => (
              <Group key={entry.id} justify="space-between" wrap="nowrap" gap="xs">
                <Text size="sm">
                  {entry.label}: {entry.refused}
                </Text>
                <Button size="compact-xs" variant="subtle" color="red" onClick={() => discard(entry.id)}>
                  Discard
                </Button>
              </Group>
            ))}
          </Stack>
        </Alert>
      )}
    </Stack>
  );
}
