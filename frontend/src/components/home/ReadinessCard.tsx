import { Anchor, Button, Card, Group, Paper, Stack, Text, ThemeIcon } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleX,
  IconMoonStars,
  IconRun,
  IconWalk,
} from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import type { ReadinessReason, ReadinessSuggestion } from "../../api/client";
import { useReadiness } from "../../api/insights";
import { useUpdatePlanned } from "../../api/planning";
import { formatWeekday } from "../../lib/dates";
import {
  VERDICTS,
  keepPlan,
  orderedReasons,
  planKept,
  reasonText,
  suggestionText,
} from "../../lib/readiness";

const VERDICT_ICONS = { go: IconRun, easy: IconWalk, rest: IconMoonStars };

const SIGNALS: Record<
  ReadinessReason["signal"],
  { Icon: typeof IconCircleCheck; color: string; label: string }
> = {
  good: { Icon: IconCircleCheck, color: "teal.7", label: "Fine" },
  caution: { Icon: IconAlertTriangle, color: "yellow.7", label: "Take care" },
  stop: { Icon: IconCircleX, color: "red.7", label: "Stop" },
};

/** The way to take it easy today: today's hard session swapped or moved, or the plan kept. */
function Suggestion({ suggestion, today }: { suggestion: ReadinessSuggestion; today: string }) {
  const [kept, setKept] = useState(() => planKept(today));
  const update = useUpdatePlanned();
  const [taking, setTaking] = useState(false);
  if (kept) return null;

  const take = async () => {
    setTaking(true);
    try {
      await update.mutateAsync({ id: suggestion.planned_id, body: { date: suggestion.to_date } });
      if (suggestion.kind === "swap" && suggestion.other_id) {
        await update.mutateAsync({ id: suggestion.other_id, body: { date: today } });
      }
      const moved = `${suggestion.title} moved to ${formatWeekday(suggestion.to_date)}`;
      notifications.show({
        message:
          suggestion.kind === "swap" ? `${moved}; ${suggestion.other_title} is today` : moved,
      });
    } finally {
      setTaking(false);
    }
  };

  return (
    <Paper withBorder p="xs" mt={6}>
      <Text size="sm" mb={6}>
        {suggestionText(suggestion, today)}
      </Text>
      <Group gap="xs">
        <Button size="xs" onClick={() => void take()} loading={taking}>
          {suggestion.kind === "swap" ? "Swap" : "Move"}
        </Button>
        <Button
          size="xs"
          variant="default"
          onClick={() => {
            keepPlan(today);
            setKept(true);
          }}
        >
          Keep the plan
        </Button>
      </Group>
      {update.error && (
        <Text size="xs" c="red" mt={4}>
          {update.error.message}
        </Text>
      )}
    </Paper>
  );
}

/**
 * Go, easy or rest today, with the reasons: last night's HRV, resting heart rate and sleep
 * against what's normal, the week's load, and anything ongoing in the journal. Hidden until
 * there's something to judge by.
 */
export function ReadinessCard() {
  const readiness = useReadiness();
  const data = readiness.data;
  if (!data?.verdict) return null;
  const verdict = VERDICTS[data.verdict];
  const VerdictIcon = VERDICT_ICONS[data.verdict];

  return (
    <Card withBorder padding="sm" component="section" aria-label="Readiness">
      <Group justify="space-between" wrap="nowrap" align="flex-start" mb={6}>
        <Group gap="sm" wrap="nowrap">
          <ThemeIcon color={verdict.color} variant="light" size="lg" radius="xl">
            <VerdictIcon size={20} />
          </ThemeIcon>
          <div>
            <Text fw={600}>{verdict.title}</Text>
            <Text size="sm" c="dimmed">
              {verdict.text}
            </Text>
          </div>
        </Group>
        <Anchor component={Link} to="/insights" size="sm" style={{ flexShrink: 0 }}>
          Insights
        </Anchor>
      </Group>
      <Stack gap={2}>
        {orderedReasons(data.reasons).map((reason, index) => {
          const { Icon, color, label } = SIGNALS[reason.signal];
          return (
            <Group key={index} gap={6} wrap="nowrap" c={color}>
              <Icon size={16} style={{ flexShrink: 0 }} role="img" aria-label={label} />
              <Text size="sm" c="var(--mantine-color-text)">
                {reasonText(reason, data.date)}
              </Text>
            </Group>
          );
        })}
      </Stack>
      {data.suggestion && <Suggestion suggestion={data.suggestion} today={data.date} />}
    </Card>
  );
}
