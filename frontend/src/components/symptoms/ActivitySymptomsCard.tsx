import { Button, Card, Divider, Group, Text, UnstyledButton } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { Activity, Symptom } from "../../api/client";
import { useSymptoms } from "../../api/symptoms";
import { symptomName, symptomSpan } from "../../lib/symptoms";
import { SymptomFormModal } from "./SymptomFormModal";

/** Symptoms tied to an activity, and a way to log one from it. */
export function ActivitySymptomsCard({ activity }: { activity: Activity }) {
  const symptoms = useSymptoms(activity.id);
  const [modal, setModal] = useState<{ opened: boolean; symptom: Symptom | null }>({ opened: false, symptom: null });
  const tied = symptoms.data ?? [];
  return (
    <Card withBorder padding="sm">
      <Group justify="space-between">
        <Text fw={600}>Symptoms</Text>
        <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setModal({ opened: true, symptom: null })}>
          Log one
        </Button>
      </Group>
      {tied.length === 0 ? (
        <Text size="sm" c="dimmed" mt={4}>
          None from this activity.
        </Text>
      ) : (
        tied.map((symptom, index) => (
          <div key={symptom.id}>
            {index > 0 && <Divider />}
            <UnstyledButton display="block" w="100%" py={6} onClick={() => setModal({ opened: true, symptom })}>
              <Text size="sm">
                {symptomName(symptom)}
                <Text span c="dimmed">
                  {` · ${symptomSpan(symptom)}`}
                  {symptom.severity !== null && ` · ${symptom.severity} of 10`}
                </Text>
              </Text>
            </UnstyledButton>
          </div>
        ))
      )}
      <SymptomFormModal
        opened={modal.opened}
        symptom={modal.symptom}
        defaults={{ started_on: activity.date, activity_id: activity.id }}
        onClose={() => setModal((m) => ({ ...m, opened: false }))}
      />
    </Card>
  );
}
