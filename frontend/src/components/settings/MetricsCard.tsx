import { Card, Stack, Text } from "@mantine/core";
import { MetricChoices } from "../body/MetricChoices";

/** Which measurements are offered, as on Body's "Choose" sheet. */
export function MetricsCard() {
  return (
    <Card withBorder>
      <Stack gap="sm">
        <div>
          <Text fw={500}>Measurements</Text>
          <Text size="sm" c="dimmed">
            Untick what you don't track. Its readings are kept, and ticking it again brings them back.
          </Text>
        </div>
        <MetricChoices />
      </Stack>
    </Card>
  );
}
