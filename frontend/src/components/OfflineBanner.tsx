import { Alert, Button, Group, Stack, Text } from "@mantine/core";
import { useExercises, useTemplates } from "../api/strength";
import { useRecentFoods } from "../api/food";
import { useOutbox } from "../hooks/useOutbox";
import { discard } from "../lib/outbox";

/** Fetches, and so keeps on this device, what logging without a connection needs, whichever
 * screens were opened: templates and exercises to start a workout, recent foods to log one. */
export function KeepForOffline() {
  useTemplates();
  useExercises();
  useRecentFoods();
  return null;
}

/** What the server refused of the changes made without a connection, with a way to let each go.
 * (That there's no connection, and what's waiting, is the cloud in the header: SyncStatus.) */
export function OfflineBanner({ userId }: { userId: string }) {
  const refused = useOutbox(userId).filter((entry) => entry.refused);
  if (refused.length === 0) return null;
  return (
    <Alert color="red" p="xs" mb="md" title="Not saved: the server refused these">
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
  );
}
