import {
  Alert,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Skeleton,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconPencil } from "@tabler/icons-react";
import { Link, useParams } from "react-router";
import { useActivity, useActivityTypes } from "../api/activities";
import type { Activity, ActivityType } from "../api/client";
import { useGear } from "../api/gear";
import { useProfile } from "../api/profile";
import { useActivityAnalysis } from "../api/insights";
import { useActivityLaps, useActivityStream } from "../api/recordings";
import { ActivityTile } from "../components/activities/ActivityIcon";
import { BackLink } from "../components/BackLink";
import { ActivityStats } from "../components/activities/ActivityStats";
import { BestEffortsCard } from "../components/activities/BestEffortsCard";
import { FuelTakenCard } from "../components/activities/FuelTakenCard";
import { HeartRateZones } from "../components/activities/HeartRateZones";
import { LapsAndSplits } from "../components/activities/LapsAndSplits";
import { RecordingFilesCard } from "../components/activities/RecordingFilesCard";
import { RouteMap } from "../components/activities/RouteMap";
import { StreamCharts } from "../components/activities/StreamCharts";
import { NewBestsCard } from "../components/strength/NewBestsCard";
import { WorkoutSetsCard } from "../components/strength/WorkoutSetsCard";
import { ActivitySymptomsCard } from "../components/symptoms/ActivitySymptomsCard";
import { CoveredCard } from "../components/techniques/CoveredCard";
import { useUnits } from "../hooks/useUnits";
import { activityStats } from "../lib/activityStats";
import { formatDayLabel, todayIso } from "../lib/dates";
import { describeDecoupling } from "../lib/running";
import { maxHeartRate } from "../lib/streams";
import { weatherLine } from "../lib/weather";
import { useFeatures } from "../lib/features";

const TERRAIN_NAMES: Record<string, string> = {
  road: "Road",
  gravel: "Gravel or dirt road",
  trail: "Trail",
  track: "Track",
  treadmill: "Treadmill",
  mixed: "Mixed terrain",
};

// Rides read better as speed; everything else on the move as pace.
const SPEED_TYPES = new Set(["bike"]);

/** The heading: what it was, and when. */
function Heading({ activity, type }: { activity: Activity; type: ActivityType | undefined }) {
  const typeName = type?.name ?? activity.type;
  const when = [
    formatDayLabel(activity.date),
    activity.start_time?.slice(0, 5),
    activity.title ? typeName : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Group justify="space-between" align="flex-start" wrap="nowrap">
      <Group gap="sm" wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
        <ActivityTile type={activity.type} size={44} />
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Title order={2} style={{ overflowWrap: "anywhere" }}>
            {activity.title || typeName}
          </Title>
          <Text size="sm" c="dimmed">
            {when}
          </Text>
        </Stack>
      </Group>
      <Button
        component={Link}
        to={`/activities/${activity.id}/edit`}
        variant="default"
        leftSection={<IconPencil size={16} />}
        style={{ flexShrink: 0 }}
      >
        Edit
      </Button>
    </Group>
  );
}

export function ActivityPage() {
  const { activityId } = useParams();
  const activity = useActivity(activityId);
  const types = useActivityTypes();
  const units = useUnits();

  if (activity.isError) return <Alert color="red">{activity.error.message}</Alert>;
  if (!activity.data || !units.ready) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  const type = types.data?.find((t) => t.key === activity.data.type);
  return <ActivityView activity={activity.data} type={type} units={units} />;
}

function ActivityView({
  activity,
  type,
  units,
}: {
  activity: Activity;
  type: ActivityType | undefined;
  units: ReturnType<typeof useUnits>;
}) {
  const stream = useActivityStream(activity.id, activity.has_stream);
  const { on } = useFeatures();
  const laps = useActivityLaps(activity.id);
  const gear = useGear();
  const profile = useProfile();
  const showSpeed = SPEED_TYPES.has(activity.type);
  const columns = stream.data?.data;
  const hasHeartRate = Boolean(columns?.hr?.some((v) => v != null));
  const gearName = gear.data?.find((g) => g.id === activity.gear_id)?.name;
  const context = [
    activity.terrain && TERRAIN_NAMES[activity.terrain],
    gearName,
    activity.location,
  ].filter(Boolean);
  const device = typeof activity.extra.device === "string" ? activity.extra.device : null;
  const weather = weatherLine(activity.extra.weather, units);
  const analysis = useActivityAnalysis(
    activity.id,
    Boolean(activity.avg_hr && activity.distance_m),
  );
  const drift = analysis.data?.decoupling_pct;
  const strength = type?.category === "strength" || activity.set_count > 0;

  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/activities" label="Activities" />
        <Heading activity={activity} type={type} />
        <ActivityStats stats={activityStats(activity, units, showSpeed)} />
        {context.length > 0 && (
          <Text size="sm" c="dimmed">
            {context.join(" · ")}
          </Text>
        )}
        {weather && (
          <Text size="sm" c="dimmed">
            Weather: {weather}
          </Text>
        )}
        {analysis.data?.efficiency != null && (
          <Text size="sm" c="dimmed">
            Aerobic efficiency {analysis.data.efficiency.toFixed(2)}
            {drift != null && (
              <>
                {" · decoupling "}
                <Text span c={describeDecoupling(drift).tone === "warning" ? "orange" : undefined}>
                  {describeDecoupling(drift).text}
                </Text>
              </>
            )}
          </Text>
        )}

        {activity.has_stream && !columns && stream.isPending && <Skeleton h={240} />}
        {stream.isError && <Alert color="red">{stream.error.message}</Alert>}
        {columns && activity.has_route && (
          <Card withBorder padding="sm">
            <RouteMap columns={columns} />
          </Card>
        )}
        {columns && (
          <Card withBorder padding="sm">
            <StreamCharts columns={columns} distanceUnit={units.distance} showSpeed={showSpeed} />
          </Card>
        )}
        <LapsAndSplits
          laps={laps.data ?? []}
          columns={columns}
          unit={units.distance}
          showSpeed={showSpeed}
        />
        {activity.has_stream && on("running") && <BestEffortsCard activityId={activity.id} unit={units.distance} />}
        {columns && hasHeartRate && (
          <Card withBorder padding="sm">
            <Text fw={600} mb="xs">
              Heart-rate zones
            </Text>
            <HeartRateZones
              columns={columns}
              maxHr={profile.data ? maxHeartRate(profile.data, todayIso()) : null}
            />
          </Card>
        )}

        {type?.category === "endurance" && on("fuel") && <FuelTakenCard activity={activity} />}
        {type?.category === "martial_arts" && on("martial_arts") && <CoveredCard activity={activity} />}
        {strength && <NewBestsCard activity={activity} unit={units.lifting} />}
        {strength && <WorkoutSetsCard activity={activity} profileUnit={units.lifting} />}
        {activity.notes && (
          <Card withBorder padding="sm">
            <Text fw={600} mb={4}>
              Notes
            </Text>
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
              {activity.notes}
            </Text>
          </Card>
        )}
        {on("journal") && <ActivitySymptomsCard activity={activity} />}
        <RecordingFilesCard activityId={activity.id} device={device} />
      </Stack>
    </Container>
  );
}
