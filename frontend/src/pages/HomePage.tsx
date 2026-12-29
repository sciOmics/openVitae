import {
  Alert,
  Anchor,
  Button,
  Card,
  Container,
  Divider,
  Group,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconBarbell, IconPlus, IconShieldLock } from "@tabler/icons-react";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { useActivities, useActivityTypes } from "../api/activities";
import type { User } from "../api/client";
import { useProfile } from "../api/profile";
import { useTemplates } from "../api/strength";
import { ActivityRow } from "../components/activities/ActivityRow";
import { BodyTodayCard } from "../components/body/BodyTodayCard";
import { GearAlert } from "../components/gear/GearAlert";
import { TodayCard } from "../components/planning/TodayCard";
import { SupplementsTodayCard } from "../components/supplements/SupplementsTodayCard";
import { useStartWorkout } from "../hooks/useStartWorkout";
import { useUnits } from "../hooks/useUnits";
import { STARTED_AT } from "../lib/offlineCache";
import { loadDraft } from "../lib/workoutDraft";
import { useFeatures } from "../lib/features";

export function HomePage({ user }: { user: User }) {
  const { on } = useFeatures();
  const units = useUnits();
  const activities = useActivities();
  const types = useActivityTypes();
  const typeByKey = new Map(types.data?.map((t) => [t.key, t]));
  const recent = activities.data?.slice(0, 5) ?? [];
  const templates = useTemplates();
  const upNext = templates.data?.find((t) => t.up_next && !t.archived);
  const [inProgress] = useState(() => loadDraft("new"));
  const { start, starting } = useStartWorkout();
  const profile = useProfile();

  // A new account goes through the welcome steps first (or skips them).
  // Only on the server's word: a copy kept on the device may be from before the welcome steps.
  if (profile.data && !profile.data.onboarded && profile.dataUpdatedAt >= STARTED_AT) {
    return <Navigate to="/welcome" replace />;
  }

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>Hello, {user.display_name.split(" ")[0]}</Title>
        {!user.two_factor_enabled && (
          <Alert icon={<IconShieldLock />} title="Protect your health data">
            Turn on two-factor sign-in in{" "}
            <Anchor component={Link} to="/settings">
              Settings
            </Anchor>
            , so a password alone can't open your account.
          </Alert>
        )}
        <SimpleGrid cols={2}>
          {/* One tap into the gym: back to the workout under way, or straight into the next
              one; without a suggestion, the list to choose from. */}
          {inProgress ? (
            <Button component={Link} to="/workouts/session" leftSection={<IconBarbell size={18} />}>
              Resume {inProgress.title}
            </Button>
          ) : upNext ? (
            <Button
              onClick={() => void start(upNext)}
              loading={starting === upNext.id}
              leftSection={<IconBarbell size={18} />}
            >
              Start {upNext.name}
            </Button>
          ) : (
            <Button component={Link} to="/workouts" leftSection={<IconBarbell size={18} />}>
              Start workout
            </Button>
          )}
          <Button
            component={Link}
            to="/activities/new"
            variant="default"
            leftSection={<IconPlus size={18} />}
          >
            Log activity
          </Button>
        </SimpleGrid>
        <TodayCard />
        {on("gear") && <GearAlert />}
        {on("supplements") && <SupplementsTodayCard />}
        <BodyTodayCard />
        <Card withBorder padding="sm">
          <Group justify="space-between" mb={4}>
            <Text fw={600}>Recent activities</Text>
            <Anchor component={Link} to="/activities" size="sm">
              See all
            </Anchor>
          </Group>
          {activities.isSuccess && recent.length === 0 && (
            <Text size="sm" c="dimmed" py="sm">
              Nothing logged yet.
            </Text>
          )}
          <Stack gap={0}>
            {recent.map((activity, index) => (
              <div key={activity.id}>
                {index > 0 && <Divider />}
                <ActivityRow
                  activity={activity}
                  type={typeByKey.get(activity.type)}
                  distanceUnit={units.distance}
                />
              </div>
            ))}
          </Stack>
        </Card>
      </Stack>
    </Container>
  );
}
