import {
  Alert,
  Anchor,
  Badge,
  Card,
  Center,
  Container,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useState } from "react";
import { Link } from "react-router";
import type { GarminInsights, LoadSeries, RecoveryMetric } from "../api/client";
import { useGarminInsights, useRecovery, useTrainingLoad } from "../api/insights";
import { LoadRatioChart, WeeklyLoadChart } from "../components/insights/LoadCharts";
import { RecoveryChart } from "../components/insights/RecoveryChart";
import { addDays, formatDayLabel, todayIso } from "../lib/dates";
import { describeGarminStatus, describeLoadRatio, describeRecovery, type Tone } from "../lib/insights";

const RANGES = [
  { value: "91", label: "3 months" },
  { value: "182", label: "6 months" },
  { value: "365", label: "1 year" },
];

const TONE_COLORS: Record<Tone, string> = { good: "teal", neutral: "gray", warning: "orange" };

function LoadCard({ series, garmin }: { series: LoadSeries; garmin?: GarminInsights }) {
  const thisWeek = series.weeks[series.weeks.length - 1];
  const latest = [...series.days].reverse().find((d) => d.ratio != null);
  const ratio = describeLoadRatio(latest?.ratio ?? null);
  const unrated = series.weeks.reduce((sum, w) => sum + w.unrated, 0);
  const estimated = series.weeks.reduce((sum, w) => sum + w.estimated, 0);
  const anyLoad = series.weeks.some((w) => w.load > 0);
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start">
          <div>
            <Text fw={600}>Training load</Text>
            {thisWeek && (
              <Text size="sm" c="dimmed">
                This week {Math.round(thisWeek.load).toLocaleString()} · {thisWeek.sessions}{" "}
                {thisWeek.sessions === 1 ? "session" : "sessions"}
              </Text>
            )}
          </div>
          {ratio && latest && (
            <Badge color={TONE_COLORS[ratio.tone]} variant="light" size="lg">
              Ratio {latest.ratio!.toFixed(2)}
            </Badge>
          )}
        </Group>
        {ratio && <Text size="sm">{ratio.label}.</Text>}
        {garmin?.training_status && (
          <Text size="sm">
            Garmin's training status: <b>{describeGarminStatus(garmin.training_status)}</b>
            {garmin.training_status_on && (
              <Text span size="xs" c="dimmed">
                {" "}
                ({formatDayLabel(garmin.training_status_on)})
              </Text>
            )}
          </Text>
        )}
        {anyLoad ? (
          <>
            <WeeklyLoadChart weeks={series.weeks} />
            <Text size="sm" fw={600}>
              Load ratio
            </Text>
            <LoadRatioChart days={series.days} />
          </>
        ) : (
          <Text size="sm" c="dimmed">
            No load yet: log sessions with an effort (RPE) and they show up here.
          </Text>
        )}
        {estimated > 0 && (
          <Text size="xs" c="dimmed">
            {estimated} {estimated === 1 ? "session" : "sessions"} in this period had no effort, so{" "}
            {estimated === 1 ? "its load is" : "their loads are"} estimated from heart rate. Add an effort on
            the activity for your own.
          </Text>
        )}
        {unrated > 0 && (
          <Text size="xs" c="dimmed">
            {unrated} {unrated === 1 ? "session" : "sessions"} in this period had no effort or heart rate, so{" "}
            {unrated === 1 ? "it doesn't" : "they don't"} count. Add an effort on the activity to count it.
          </Text>
        )}
      </Stack>
    </Card>
  );
}

function RecoveryCard({ metric }: { metric: RecoveryMetric }) {
  const latest = metric.points[metric.points.length - 1];
  const status = describeRecovery(latest, metric.better, metric.unit);
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Text fw={600}>{metric.name}</Text>
        {status ? (
          <>
            <Group gap="xs">
              <Badge color={TONE_COLORS[status.tone]} variant="dot">
                {status.tone === "good" ? "Normal" : status.tone === "warning" ? "Look into it" : "Note"}
              </Badge>
              <Text size="sm">{status.text}</Text>
            </Group>
            <RecoveryChart metric={metric} />
          </>
        ) : (
          <Text size="sm" c="dimmed">
            No readings in this period. They come from a watch (link{" "}
            <Anchor component={Link} to="/settings/garmin" inherit>
              Garmin Connect
            </Anchor>
            ) or can be added on the{" "}
            <Anchor component={Link} to="/body" inherit>
              Body
            </Anchor>{" "}
            page.
          </Text>
        )}
      </Stack>
    </Card>
  );
}

/** Training load across every kind of training, and how recovery is going. */
export function InsightsPage() {
  const [days, setDays] = useState("182");
  const end = todayIso();
  const range = { start: addDays(end, -Number(days)), end };
  const load = useTrainingLoad(range);
  const recovery = useRecovery(range);
  const garmin = useGarminInsights();
  const error = load.error ?? recovery.error;

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Title order={2}>Load and recovery</Title>
        <SegmentedControl data={RANGES} value={days} onChange={setDays} size="xs" />
        {error && <Alert color="red">{error.message}</Alert>}
        {!load.data || !recovery.data ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : (
          <div style={{ opacity: load.isPlaceholderData ? 0.5 : 1 }}>
            <Stack>
              <LoadCard series={load.data} garmin={garmin.data} />
              {recovery.data.map((metric) => (
                <RecoveryCard key={metric.metric} metric={metric} />
              ))}
            </Stack>
          </div>
        )}
        <Text size="xs" c="dimmed">
          Load is effort (RPE, 1 to 10) times minutes, so runs, lifting and classes count in the
          same unit. The ratio compares the last week with the last four: a sudden rise is when
          injuries are most likely. The normal range for heart rate variability and resting heart
          rate is your average ± one standard deviation over the 60 days before. These are
          rules of thumb, not medical advice.
        </Text>
      </Stack>
    </Container>
  );
}
