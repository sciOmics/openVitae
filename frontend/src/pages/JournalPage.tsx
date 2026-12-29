import { Alert, Badge, Button, Card, Center, Container, Divider, Group, Loader, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { IconFirstAidKit, IconNotebook, IconPencilPlus } from "@tabler/icons-react";
import { useState } from "react";
import { Link } from "react-router";
import type { JournalEntry, Symptom } from "../api/client";
import { useJournal } from "../api/journal";
import { useSymptoms } from "../api/symptoms";
import { JournalEntryModal } from "../components/journal/JournalEntryModal";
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

const PAGE = 30;

/** Entries under their day, the newest first; each opens its form. */
function Entries({ entries, onOpen }: { entries: JournalEntry[]; onOpen: (entry: JournalEntry) => void }) {
  const [shown, setShown] = useState(PAGE);
  if (entries.length === 0) return null;
  const visible = entries.slice(0, shown);
  return (
    <Card withBorder padding="sm" component="section" aria-label="Entries">
      <Text fw={600} mb={4}>
        Entries
      </Text>
      {visible.map((entry, index) => {
        const firstOfDay = index === 0 || visible[index - 1].date !== entry.date;
        return (
          <div key={entry.id}>
            {index > 0 && firstOfDay && <Divider />}
            <UnstyledButton onClick={() => onOpen(entry)} display="block" w="100%" pt={firstOfDay ? 8 : 0} pb={8}>
              {firstOfDay && (
                <Text size="xs" c="dimmed">
                  {formatDayLabel(entry.date)}
                </Text>
              )}
              <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
                {entry.text}
              </Text>
            </UnstyledButton>
          </div>
        );
      })}
      {entries.length > shown && (
        <Button variant="subtle" size="compact-sm" mt={4} onClick={() => setShown((n) => n + PAGE)}>
          Show older
        </Button>
      )}
    </Card>
  );
}

/** The journal: notes on how things are going, and aches, injuries and illness. */
export function JournalPage() {
  const symptoms = useSymptoms();
  const journal = useJournal();
  const [modal, setModal] = useState<{ opened: boolean; symptom: Symptom | null }>({ opened: false, symptom: null });
  const [entryModal, setEntryModal] = useState<{ opened: boolean; entry: JournalEntry | null }>({
    opened: false,
    entry: null,
  });
  const all = symptoms.data ?? [];
  const entries = journal.data ?? [];
  const areas = [...new Set(all.map((s) => s.body_area).filter((a): a is string => Boolean(a)))];
  const open = (symptom: Symptom | null) => setModal({ opened: true, symptom });
  const openEntry = (entry: JournalEntry | null) => setEntryModal({ opened: true, entry });
  const pending = symptoms.isPending || journal.isPending;
  const failed = symptoms.error ?? journal.error;

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Journal</Title>
          <Group gap="xs">
            <Button variant="default" leftSection={<IconFirstAidKit size={18} />} onClick={() => open(null)}>
              Log symptom
            </Button>
            <Button leftSection={<IconPencilPlus size={18} />} onClick={() => openEntry(null)}>
              Write
            </Button>
          </Group>
        </Group>
        {pending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {failed && <Alert color="red">{failed.message}</Alert>}
        {symptoms.isSuccess && journal.isSuccess && all.length === 0 && entries.length === 0 && (
          <Stack align="center" gap="xs" py="xl">
            <IconNotebook size={32} stroke={1.5} />
            <Text c="dimmed" ta="center">
              Write down how things are going: sleep, energy, a recovery, how training felt. Log
              aches, injuries and illness too, with the activity they came from, so patterns show
              up over time.
            </Text>
          </Stack>
        )}
        <SymptomList title="Ongoing" symptoms={all.filter((s) => s.ongoing)} />
        <Entries entries={entries} onOpen={openEntry} />
        <SymptomList title="Past symptoms" symptoms={all.filter((s) => !s.ongoing)} />
      </Stack>
      <SymptomFormModal
        opened={modal.opened}
        symptom={modal.symptom}
        areas={areas}
        onClose={() => setModal((m) => ({ ...m, opened: false }))}
      />
      <JournalEntryModal
        opened={entryModal.opened}
        entry={entryModal.entry}
        onClose={() => setEntryModal((m) => ({ ...m, opened: false }))}
      />
    </Container>
  );
}
