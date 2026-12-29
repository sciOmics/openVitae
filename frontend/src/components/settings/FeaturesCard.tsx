import { Alert, Card, Skeleton, Stack, Switch, Text } from "@mantine/core";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { useProfile } from "../../api/profile";
import { FEATURES, useFeatures, useToggleFeature, type FeatureGroup } from "../../lib/features";

const GROUPS: FeatureGroup[] = ["Training", "Health", "Connections"];

/** Which parts of the app show. Hidden ones leave the menus and Home, and their background
 * work stops; their data stays, in exports too. */
export function FeaturesCard() {
  const profile = useProfile();
  const { on } = useFeatures();
  const { toggle, error } = useToggleFeature();
  const card = useRef<HTMLDivElement>(null);
  const { hash } = useLocation();
  // "Show or hide screens" on More comes straight here.
  useEffect(() => {
    if (hash === "#features" && profile.data) card.current?.scrollIntoView({ block: "start" });
  }, [hash, profile.data]);

  if (!profile.data) return <Skeleton h={200} />;
  return (
    <Card withBorder ref={card} id="features" style={{ scrollMarginTop: 72 }}>
      <Stack gap="sm">
        <div>
          <Text fw={500}>Screens</Text>
          <Text size="sm" c="dimmed">
            Hide what you don't track. Its data is kept, and showing it again brings it all back.
          </Text>
        </div>
        {error && <Alert color="red">{error.message}</Alert>}
        {GROUPS.map((group) => (
          <Stack key={group} gap={8}>
            <Text size="sm" fw={600} c="dimmed">
              {group}
            </Text>
            {FEATURES.filter((f) => f.group === group).map((feature) => (
              <Switch
                key={feature.key}
                label={feature.label}
                description={feature.description}
                checked={on(feature.key)}
                onChange={(event) => toggle(feature.key, event.currentTarget.checked)}
              />
            ))}
          </Stack>
        ))}
      </Stack>
    </Card>
  );
}
