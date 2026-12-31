import { Alert, Checkbox, SimpleGrid, Stack, Text } from "@mantine/core";
import { useMetrics } from "../../api/measurements";
import { METRIC_GROUPS } from "../../lib/metrics";
import { useShownMetrics, useToggleMetric } from "../../lib/shownMetrics";

/** A box for each measurement, to choose the ones you track. One turned off leaves Body,
 * Home, Charts and Goals; its readings are kept. */
export function MetricChoices() {
  const metrics = useMetrics();
  const { shown } = useShownMetrics();
  const { toggle, error } = useToggleMetric();
  const live = (metrics.data ?? []).filter((m) => !m.archived);

  return (
    <Stack gap="sm" role="group" aria-label="Measurements you track">
      {error && <Alert color="red">{error.message}</Alert>}
      {METRIC_GROUPS.map((group) => {
        const inGroup = live.filter((m) => m.category === group.key);
        if (!inGroup.length) return null;
        return (
          <Stack key={group.key} gap={8}>
            <Text size="sm" fw={600} c="dimmed">
              {group.label}
            </Text>
            <SimpleGrid cols={{ base: 1, xs: 2 }} spacing={8} verticalSpacing={8}>
              {inGroup.map((m) => (
                <Checkbox
                  key={m.key}
                  label={m.name}
                  checked={shown(m.key)}
                  onChange={(event) => toggle(m.key, event.currentTarget.checked)}
                />
              ))}
            </SimpleGrid>
          </Stack>
        );
      })}
      <Text size="xs" c="dimmed">
        Ones a watch records, like sleep and resting heart rate, show on Body once there are readings.
      </Text>
    </Stack>
  );
}
