import { Alert, Button, Group, Text } from "@mantine/core";
import { useLocation } from "react-router";
import { featureLabel, useFeatures, useToggleFeature } from "../lib/features";
import { activeEntry } from "../lib/navigation";
import { MORE_NAV } from "./navigation";

/** On a screen whose part of the app is hidden (opened from a link or an old notification),
 * says so, with a way to show it again. */
export function HiddenFeatureNotice() {
  const { pathname } = useLocation();
  const { on } = useFeatures();
  const { toggle, saving } = useToggleFeature();
  const index = activeEntry(
    MORE_NAV.map((entry) => [entry.to, ...(entry.also ?? [])]),
    pathname,
  );
  const feature = index >= 0 ? MORE_NAV[index].feature : undefined;
  if (!feature || on(feature)) return null;
  return (
    <Alert color="gray" p="xs" mb="md">
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm">{featureLabel(feature)} is hidden from the menus. Your data is kept.</Text>
        <Button size="compact-sm" variant="light" loading={saving} onClick={() => toggle(feature, true)}>
          Show it again
        </Button>
      </Group>
    </Alert>
  );
}
