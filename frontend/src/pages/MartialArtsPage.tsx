import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconBook2, IconClipboardList, IconPlus, IconStopwatch } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useActivityTypes } from "../api/activities";
import type { DisciplineSummary, MatWeek, Milestone } from "../api/client";
import { useCreateMilestone, useMilestones } from "../api/goals";
import { useMartialArts } from "../api/insights";
import { EChart, type ChartOption } from "../components/charts/EChart";
import { MilestoneFormModal } from "../components/goals/MilestoneFormModal";
import { useChartTheme } from "../hooks/useChartTheme";
import { addDays, formatDayLabel, formatSpan, todayIso } from "../lib/dates";
import { rankLabel } from "../lib/matSession";
import { formatHoursMinutes } from "../lib/units";

const RANGES = [
  { value: "91", label: "3 months" },
  { value: "182", label: "6 months" },
  { value: "365", label: "1 year" },
];

function weekLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function sessionCount(count: number): string {
  return `${count} ${count === 1 ? "session" : "sessions"}`;
}

/** Hours on the mat per week, one bar each; the tooltip breaks them down by discipline. */
function MatTimeChart({ weeks, names }: { weeks: MatWeek[]; names: Record<string, string> }) {
  const theme = useChartTheme();
  const option = useMemo<ChartOption>(
    () => ({
      animationDuration: 300,
      grid: { left: 4, right: 4, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "category",
        data: weeks.map((w) => w.week_start),
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: { color: theme.textMuted, hideOverlap: true, formatter: weekLabel },
      },
      yAxis: {
        type: "value",
        splitNumber: 4,
        axisLabel: { color: theme.textMuted, formatter: (v: number) => `${v} h` },
        splitLine: { lineStyle: { color: theme.grid, width: 1 } },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow", shadowStyle: { color: theme.grid, opacity: 0.4 } },
        backgroundColor: theme.tooltip,
        borderColor: theme.tooltipBorder,
        padding: [6, 8],
        formatter: (params: unknown) => {
          const week = weeks[(params as { dataIndex: number }[])[0]?.dataIndex ?? 0];
          const parts = Object.entries(week.by_discipline)
            .sort((a, b) => b[1] - a[1])
            .map(
              ([key, seconds]) =>
                `<div><b style="color:${theme.textPrimary}">${formatHoursMinutes(seconds)}</b> <span style="color:${theme.textSecondary}">${names[key] ?? key}</span></div>`,
            );
          return (
            `<div style="color:${theme.textSecondary};font-size:12px">Week of ${weekLabel(week.week_start)} · ${sessionCount(week.sessions)}</div>` +
            `<b style="color:${theme.textPrimary}">${formatHoursMinutes(week.mat_s)}</b> <span style="color:${theme.textSecondary}">in all</span>` +
            (parts.length > 1 ? parts.join("") : "")
          );
        },
      },
      series: [
        {
          name: "Mat time",
          type: "bar",
          data: weeks.map((w) => Number((w.mat_s / 3600).toFixed(2))),
          itemStyle: { color: theme.accent, borderRadius: [4, 4, 0, 0] },
          barMaxWidth: 22,
        },
      ],
    }),
    [weeks, names, theme],
  );
  return <EChart option={option} height={180} label="Hours of martial-arts training per week" />;
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <Paper withBorder radius="md" px="sm" py={6}>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600} style={{ fontVariantNumeric: "tabular-nums" }}>
        {value}
      </Text>
    </Paper>
  );
}

/** One discipline: its current rank and the training since, the period's numbers, and the
 * ranks before. */
function DisciplineCard({
  summary,
  weekCount,
  ranks,
  onAddRank,
  onEditRank,
}: {
  summary: DisciplineSummary;
  weekCount: number;
  ranks: Milestone[];
  onAddRank: () => void;
  onEditRank: (rank: Milestone) => void;
}) {
  const current = ranks.find((r) => r.id === summary.rank_milestone_id);
  const addStripe = useCreateMilestone();
  const earlier = ranks.filter((r) => r.id !== summary.rank_milestone_id && r.date < (summary.promoted_on ?? ""));
  return (
    <Card withBorder padding="sm" aria-label={summary.name} component="section">
      <Group justify="space-between" wrap="nowrap" mb={4}>
        <Text fw={600}>{summary.name}</Text>
        <Button variant="subtle" size="compact-sm" leftSection={<IconPlus size={14} />} onClick={onAddRank}>
          New rank
        </Button>
      </Group>
      {summary.rank && summary.promoted_on ? (
        <div>
          <Anchor
            component="button"
            type="button"
            fw={600}
            size="lg"
            c="var(--mantine-color-text)"
            onClick={() => current && onEditRank(current)}
          >
            {rankLabel(summary.rank, summary.stripes)}
          </Anchor>
          <Group gap="xs" wrap="nowrap">
            <Text size="sm" c="dimmed">
              Since {formatDayLabel(summary.promoted_on)} · {formatSpan(summary.promoted_on)}
            </Text>
            {current && (
              <Button
                variant="subtle"
                size="compact-xs"
                loading={addStripe.isPending}
                onClick={() =>
                  addStripe.mutate({
                    date: todayIso(),
                    kind: "rank",
                    title: current.title,
                    activity_type: current.activity_type,
                    stripes: (current.stripes ?? 0) + 1,
                  })
                }
              >
                Add a stripe
              </Button>
            )}
          </Group>
          <Text size="sm">
            {sessionCount(summary.sessions_since_promotion ?? 0)} ·{" "}
            {formatHoursMinutes(summary.mat_s_since_promotion ?? 0)} on the mat since
          </Text>
        </div>
      ) : (
        <Text size="sm" c="dimmed">
          No rank recorded yet.
        </Text>
      )}
      <SimpleGrid cols={3} spacing="xs" mt="sm">
        <Tile label="Sessions" value={String(summary.sessions)} />
        <Tile label="Mat time" value={formatHoursMinutes(summary.mat_s)} />
        <Tile label="A week" value={formatHoursMinutes(summary.mat_s / Math.max(weekCount, 1))} />
        {summary.sparring_s > 0 && <Tile label="Sparring" value={formatHoursMinutes(summary.sparring_s)} />}
        {summary.drilling_s > 0 && <Tile label="Drilling" value={formatHoursMinutes(summary.drilling_s)} />}
        {summary.rounds > 0 && <Tile label="Rounds" value={String(summary.rounds)} />}
      </SimpleGrid>
      {summary.techniques.length > 0 && (
        <Stack gap={2} mt="sm">
          <Text size="xs" c="dimmed">
            Covered most
          </Text>
          {summary.techniques.map((technique) => (
            <Group key={technique.technique_id} justify="space-between" wrap="nowrap" gap="xs">
              <Anchor component={Link} to={`/martial-arts/techniques/${technique.technique_id}`} size="sm" truncate>
                {technique.name}
              </Anchor>
              <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {technique.sessions}× · {formatDayLabel(technique.last)}
              </Text>
            </Group>
          ))}
        </Stack>
      )}
      {summary.untimed_sessions > 0 && (
        <Text size="xs" c="dimmed" mt={4}>
          {sessionCount(summary.untimed_sessions)} without a time {summary.untimed_sessions === 1 ? "isn't" : "aren't"}{" "}
          in the hours.
        </Text>
      )}
      {earlier.length > 0 && (
        <Stack gap={2} mt="sm">
          <Text size="xs" c="dimmed">
            Before
          </Text>
          {earlier.map((rank) => (
            <Group key={rank.id} justify="space-between" wrap="nowrap" gap="xs">
              <Anchor component="button" type="button" size="sm" onClick={() => onEditRank(rank)}>
                {rankLabel(rank.title, rank.stripes)}
              </Anchor>
              <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {formatDayLabel(rank.date)}
                {rank.until && ` · held ${formatSpan(rank.date, addDays(rank.until, 1))}`}
              </Text>
            </Group>
          ))}
        </Stack>
      )}
    </Card>
  );
}

type ModalState = { opened: boolean; milestone: Milestone | null; discipline: string | null };

/** Martial arts: time on the mat per week, and each discipline's rank and the training since. */
export function MartialArtsPage() {
  const [days, setDays] = useState("182");
  const end = todayIso();
  const insights = useMartialArts({ start: addDays(end, -Number(days)), end });
  const milestones = useMilestones();
  const types = useActivityTypes();
  const [modal, setModal] = useState<ModalState>({ opened: false, milestone: null, discipline: null });

  const ranks = (milestones.data ?? []).filter((m) => m.kind === "rank");
  const names = Object.fromEntries((insights.data?.disciplines ?? []).map((d) => [d.discipline, d.name]));
  const addRank = (discipline: string | null) => setModal({ opened: true, milestone: null, discipline });
  const editRank = (milestone: Milestone) => setModal({ opened: true, milestone, discipline: null });

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Martial arts</Title>
          <Group gap="xs">
            <Button component={Link} to="/martial-arts/techniques" variant="default" size="xs" leftSection={<IconBook2 size={14} />}>
              Techniques
            </Button>
            <Button component={Link} to="/martial-arts/techniques?tab=plans" variant="default" size="xs" leftSection={<IconClipboardList size={14} />}>
              Class plans
            </Button>
            <Button component={Link} to="/martial-arts/techniques?tab=bag" variant="default" size="xs" leftSection={<IconStopwatch size={14} />}>
              Bag workouts
            </Button>
          </Group>
        </Group>
        <SegmentedControl data={RANGES} value={days} onChange={setDays} size="xs" />
        {insights.isError && <Alert color="red">{insights.error.message}</Alert>}
        {!insights.data ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : insights.data.disciplines.length === 0 ? (
          <Stack align="center" py="xl" gap="xs">
            <Text c="dimmed" ta="center">
              No martial-arts sessions or ranks yet. Log a session (BJJ, Muay Thai or your own kind),
              or add the rank you hold.
            </Text>
            <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => addRank(null)}>
              Add a rank
            </Button>
          </Stack>
        ) : (
          <Stack style={{ opacity: insights.isPlaceholderData ? 0.5 : 1 }}>
            <Card withBorder padding="sm">
              <Text fw={600} mb={4}>
                Mat time per week
              </Text>
              {insights.data.weeks.some((w) => w.sessions > 0) ? (
                <MatTimeChart weeks={insights.data.weeks} names={names} />
              ) : (
                <Text size="sm" c="dimmed">
                  No sessions in this period.
                </Text>
              )}
            </Card>
            {insights.data.disciplines.map((summary) => (
              <DisciplineCard
                key={summary.discipline}
                summary={summary}
                weekCount={insights.data.weeks.length}
                ranks={ranks
                  .filter((r) => r.activity_type === summary.discipline)
                  .sort((a, b) => b.date.localeCompare(a.date))}
                onAddRank={() => addRank(summary.discipline)}
                onEditRank={editRank}
              />
            ))}
          </Stack>
        )}
        <Text size="xs" c="dimmed">
          Ranks are milestones of the kind “rank”, with the discipline as their training; they're
          also listed under{" "}
          <Anchor component={Link} to="/goals" inherit>
            Goals and milestones
          </Anchor>
          . Sessions count from the day a rank was awarded.
        </Text>
      </Stack>
      <MilestoneFormModal
        opened={modal.opened}
        milestone={modal.milestone}
        types={types.data ?? []}
        preset={{ kind: "rank", activity_type: modal.discipline }}
        title={modal.milestone ? "Edit rank" : "New rank"}
        onClose={() => setModal((m) => ({ ...m, opened: false }))}
      />
    </Container>
  );
}
