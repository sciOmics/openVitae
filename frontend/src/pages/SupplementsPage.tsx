import {
  Alert,
  Box,
  Button,
  Card,
  Center,
  Container,
  Group,
  Loader,
  Stack,
  Text,
  Title,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { Intake, Supplement } from "../api/client";
import { useIntakes, useSupplements } from "../api/supplements";
import { SupplementFormModal } from "../components/supplements/SupplementFormModal";
import { Flame } from "../components/motion/Flame";
import { useChartTheme } from "../hooks/useChartTheme";
import { addDays, formatDayLabel, todayIso } from "../lib/dates";
import { formatDose, scheduleLabel } from "../lib/supplements";

const STRIP_DAYS = 28;

/** The last four weeks as a row of days, filled where the supplement was taken. */
function AdherenceStrip({ dates, taken }: { dates: string[]; taken: Set<string> }) {
  const theme = useChartTheme();
  const count = dates.filter((d) => taken.has(d)).length;
  return (
    <Stack gap={4}>
      <Group gap={2} wrap="nowrap" aria-hidden>
        {dates.map((date) => (
          <Tooltip key={date} label={`${formatDayLabel(date)}: ${taken.has(date) ? "taken" : "not taken"}`}>
            <Box
              h={14}
              style={{
                flex: 1,
                borderRadius: 2,
                background: taken.has(date) ? theme.accent : theme.grid,
              }}
            />
          </Tooltip>
        ))}
      </Group>
      <Text size="xs" c="dimmed">
        Taken on {count} of the last {STRIP_DAYS} days
      </Text>
    </Stack>
  );
}

export function SupplementsPage() {
  const supplements = useSupplements();
  const today = todayIso();
  const start = addDays(today, -(STRIP_DAYS - 1));
  const intakes = useIntakes(start);
  // undefined: closed; null: adding; a Supplement: editing it.
  const [editing, setEditing] = useState<Supplement | null | undefined>(undefined);

  const dates = Array.from({ length: STRIP_DAYS }, (_, i) => addDays(start, i));
  const takenBy = new Map<string, Set<string>>();
  for (const intake of intakes.data ?? ([] as Intake[])) {
    const set = takenBy.get(intake.supplement_id) ?? new Set<string>();
    set.add(intake.date);
    takenBy.set(intake.supplement_id, set);
  }

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Supplements</Title>
          <Button leftSection={<IconPlus size={18} />} onClick={() => setEditing(null)}>
            Add supplement
          </Button>
        </Group>
        {supplements.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {supplements.isError && <Alert color="red">{supplements.error.message}</Alert>}
        {supplements.data?.length === 0 && (
          <Text c="dimmed" ta="center" py="xl">
            Add what you take, like creatine or a protein shake, then tick it off each day from
            the home screen.
          </Text>
        )}
        {supplements.data?.map((supplement) => (
          <UnstyledButton key={supplement.id} onClick={() => setEditing(supplement)}>
            <Card withBorder padding="sm">
              <Stack gap={6}>
                <Group justify="space-between" wrap="nowrap">
                  <Text fw={600} c={supplement.archived ? "dimmed" : undefined}>
                    {supplement.name}
                    {supplement.archived && " (archived)"}
                  </Text>
                  {supplement.streak_days ? (
                    <Group gap={4} wrap="nowrap">
                      <Flame days={supplement.streak_days} />
                      <Text size="sm">{supplement.streak_days}-day streak</Text>
                    </Group>
                  ) : null}
                </Group>
                <Text size="sm" c="dimmed">
                  {[
                    `${formatDose(supplement.dose, supplement.unit)} ${scheduleLabel(supplement.schedule)}`,
                    supplement.protein_g != null && `${supplement.protein_g} g protein`,
                    supplement.calories != null && `${supplement.calories} kcal`,
                    supplement.last_taken_on && `last taken ${formatDayLabel(supplement.last_taken_on)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
                <AdherenceStrip dates={dates} taken={takenBy.get(supplement.id) ?? new Set()} />
              </Stack>
            </Card>
          </UnstyledButton>
        ))}
      </Stack>
      <SupplementFormModal
        opened={editing !== undefined}
        supplement={editing ?? null}
        onClose={() => setEditing(undefined)}
      />
    </Container>
  );
}
