import {
  Alert,
  Button,
  Checkbox,
  Group,
  List,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import { useActivityTypes } from "../../api/activities";
import type { DraftedWorkout, PlanDraft } from "../../api/client";
import { useDraftPlan } from "../../api/coach";
import { useCreatePlanned } from "../../api/planning";
import { useUnits } from "../../hooks/useUnits";
import { addDays, formatDayLabel, todayIso } from "../../lib/dates";
import { formatDistance, formatHoursMinutes } from "../../lib/units";

const WEEKS = [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: n === 1 ? "1 week" : `${n} weeks` }));

/** The draft's workouts to tick, and adding the ticked ones to the plan. */
function Draft({
  draft,
  planId,
  onBack,
  onAdded,
}: {
  draft: PlanDraft;
  planId: string | null;
  onBack: () => void;
  onAdded: () => void;
}) {
  const units = useUnits();
  const types = useActivityTypes();
  const create = useCreatePlanned();
  const [kept, setKept] = useState(draft.workouts.map(() => true));
  // Ids made once, so adding again after a failure doesn't plan anything twice.
  const [ids] = useState(() => draft.workouts.map(() => crypto.randomUUID()));
  const count = kept.filter(Boolean).length;
  const typeName = (key: string) => types.data?.find((t) => t.key === key)?.name ?? key;

  function describe(workout: DraftedWorkout): string {
    return [
      workout.title ? `${typeName(workout.type)}: ${workout.title}` : typeName(workout.type),
      workout.template,
      workout.target_distance_m ? formatDistance(workout.target_distance_m, units.distance, 1) : null,
      workout.target_duration_s ? formatHoursMinutes(workout.target_duration_s) : null,
      workout.time_of_day !== "any" ? workout.time_of_day : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function add() {
    const body = draft.workouts
      .map((w, i) => ({
        id: ids[i],
        plan_id: planId,
        date: w.date,
        time_of_day: w.time_of_day,
        type: w.type,
        title: w.title,
        template_id: w.template_id,
        target_distance_m: w.target_distance_m,
        target_duration_s: w.target_duration_s,
        notes: w.notes,
        tags: [],
      }))
      .filter((_, i) => kept[i]);
    create.mutate(body, {
      onSuccess: () => {
        notifications.show({ message: count === 1 ? "Added to the plan" : `${count} workouts added to the plan` });
        onAdded();
      },
    });
  }

  return (
    <Stack>
      {draft.summary && <Text size="sm">{draft.summary}</Text>}
      {draft.workouts.length === 0 ? (
        <Text size="sm" c="dimmed">
          The coach didn't propose any workouts.
        </Text>
      ) : (
        <Stack gap="xs">
          {draft.workouts.map((workout, i) => (
            <Checkbox
              key={ids[i]}
              checked={kept[i]}
              onChange={(e) => {
                const checked = e.currentTarget.checked;
                setKept((all) => all.map((k, j) => (j === i ? checked : k)));
              }}
              label={
                <span>
                  <Text span size="sm" fw={500}>
                    {formatDayLabel(workout.date)}
                  </Text>
                  {" · "}
                  <Text span size="sm">
                    {describe(workout)}
                  </Text>
                </span>
              }
              description={workout.notes}
            />
          ))}
        </Stack>
      )}
      {draft.notes.length > 0 && (
        <Alert color="yellow" title="Worth a look">
          <List size="sm">
            {draft.notes.map((note) => (
              <List.Item key={note}>{note}</List.Item>
            ))}
          </List>
        </Alert>
      )}
      {create.error && <Alert color="red">{create.error.message}</Alert>}
      <Group>
        <Button onClick={add} loading={create.isPending} disabled={count === 0}>
          {count === 1 ? "Add 1 to the plan" : `Add ${count} to the plan`}
        </Button>
        <Button variant="default" onClick={onBack} disabled={create.isPending}>
          Change the request
        </Button>
      </Group>
    </Stack>
  );
}

/** Ask the coach for a draft of the next weeks, then pick what goes in the plan. */
export function DraftPlanModal({
  opened,
  planId,
  onClose,
}: {
  opened: boolean;
  planId: string | null;
  onClose: () => void;
}) {
  const draft = useDraftPlan();
  const [request, setRequest] = useState("");
  const [start, setStart] = useState(() => addDays(todayIso(), 1));
  const [weeks, setWeeks] = useState("2");

  function close() {
    draft.reset();
    onClose();
  }

  return (
    <Modal opened={opened} onClose={close} title="Draft with the coach" size="lg">
      {draft.data ? (
        <Draft
          key={JSON.stringify(draft.data)}
          draft={draft.data}
          planId={planId}
          onBack={() => draft.reset()}
          onAdded={close}
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (request.trim()) draft.mutate({ request: request.trim(), start, weeks: Number(weeks) });
          }}
        >
          <Stack>
            <Textarea
              label="What should it plan?"
              placeholder="Four runs a week with a long run on Sundays, and two strength sessions."
              autosize
              minRows={3}
              maxRows={8}
              data-autofocus
              value={request}
              onChange={(e) => setRequest(e.currentTarget.value)}
            />
            <SimpleGrid cols={2}>
              <TextInput
                label="Starting"
                type="date"
                value={start}
                onChange={(e) => setStart(e.currentTarget.value || start)}
              />
              <Select
                label="For"
                data={WEEKS}
                value={weeks}
                allowDeselect={false}
                onChange={(value) => value && setWeeks(value)}
              />
            </SimpleGrid>
            {draft.error && <Alert color="red">{draft.error.message}</Alert>}
            <Text size="xs" c="dimmed">
              Your last six weeks of training, what's already planned and the races ahead go to
              the coach's model. Nothing is planned until you pick it.
            </Text>
            <Group>
              <Button type="submit" loading={draft.isPending} disabled={!request.trim()}>
                Draft it
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
