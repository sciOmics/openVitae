import { Alert, Badge, Button, Card, Center, Container, Divider, Group, Loader, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { IconFirstAidKit, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import type { Symptom } from "../api/client";
import { useSymptoms } from "../api/symptoms";
import { SymptomFormModal } from "../components/symptoms/SymptomFormModal";
import { formatDayLabel } from "../lib/dates";
import { symptomName, symptomSpan } from "../lib/symptoms";

/** Symptoms in a card; each opens its own page, with what came before it. */
function SymptomList({ title, symptoms }: { title: string; symptoms: Symptom[] }) {
  if (symptoms.length === 0) return null;
  return (
    <Card withBorder padding="sm">
      <Text fw={600} mb={4}>
        {title}
      </Text>
      {symptoms.map((symptom, index) => (
        <div key={symptom.id}>
          {index > 0 && <Divider />}
          <UnstyledButton component={Link} to={`/symptoms/${symptom.id}`} display="block" w="100%" py={8}>
            <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
              <Stack gap={0} style={{ minWidth: 0 }}>
                <Text fw={500}>{symptomName(symptom)}</Text>
                <Text size="xs" c="dimmed">
                  {formatDayLabel(symptom.started_on)}
                  {symptom.resolved_on && ` – ${formatDayLabel(symptom.resolved_on)}`}
                  {` · ${symptomSpan(symptom)}`}
                </Text>
                {symptom.notes && (
                  <Text size="xs" lineClamp={2}>
                    {symptom.notes}
                  </Text>
                )}
              </Stack>
              {symptom.severity !== null && (
                <Badge variant="light" color={symptom.severity >= 7 ? "red" : symptom.severity >= 4 ? "orange" : "gray"} style={{ flexShrink: 0 }}>
                  {symptom.severity} of 10
                </Badge>
              )}
            </Group>
          </UnstyledButton>
        </div>
      ))}
    </Card>
  );
}

/** Pain, injuries and illness: what's going on now, and what has been. */
export function SymptomsPage() {
  const symptoms = useSymptoms();
  const [modal, setModal] = useState<{ opened: boolean; symptom: Symptom | null }>({ opened: false, symptom: null });
  const all = symptoms.data ?? [];
  const areas = [...new Set(all.map((s) => s.body_area).filter((a): a is string => Boolean(a)))];
  const open = (symptom: Symptom | null) => setModal({ opened: true, symptom });

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Symptoms</Title>
          <Button leftSection={<IconPlus size={18} />} onClick={() => open(null)}>
            Log symptom
          </Button>
        </Group>
        {symptoms.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {symptoms.isError && <Alert color="red">{symptoms.error.message}</Alert>}
        {symptoms.isSuccess && all.length === 0 && (
          <Stack align="center" gap="xs" py="xl">
            <IconFirstAidKit size={32} stroke={1.5} />
            <Text c="dimmed" ta="center">
              Note aches, injuries and illness as they happen, with the activity they came from,
              so patterns show up over time.
            </Text>
          </Stack>
        )}
        <SymptomList title="Ongoing" symptoms={all.filter((s) => s.ongoing)} />
        <SymptomList title="Past" symptoms={all.filter((s) => !s.ongoing)} />
      </Stack>
      <SymptomFormModal
        opened={modal.opened}
        symptom={modal.symptom}
        areas={areas}
        onClose={() => setModal((m) => ({ ...m, opened: false }))}
      />
    </Container>
  );
}
