import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Center,
  Checkbox,
  Container,
  Group,
  Loader,
  Modal,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Spoiler,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { IconEdit, IconPlayerPlay } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useCreateActivity } from "../api/activities";
import type { SessionPlan, Technique } from "../api/client";
import { useSessionPlan, useSetCovered, useTechniques } from "../api/techniques";
import { BackLink } from "../components/BackLink";
import { LevelBadge, LinkList, NotesText } from "../components/techniques/TechniqueBits";
import { formatDayLabel, todayIso } from "../lib/dates";
import {
  clearPlanSession,
  elapsedSeconds,
  loadPlanSession,
  localDateAndTime,
  planSessionPayload,
  savePlanSession,
  startPlanSession,
  type PlanSession,
} from "../lib/planSession";
import { blockLabel } from "../lib/techniques";
import { formatDuration } from "../lib/units";

export function SessionPlanPage() {
  const { planId } = useParams();
  const plan = useSessionPlan(planId);
  const techniques = useTechniques();
  if (plan.isError) return <Alert color="red">{plan.error.message}</Alert>;
  if (!plan.data || !techniques.data) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  return <PlanView key={plan.data.id} plan={plan.data} techniques={techniques.data} />;
}

function Elapsed({ session }: { session: PlanSession }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Text fw={700} size="xl" style={{ fontVariantNumeric: "tabular-nums" }} aria-label="Time on the mat">
      {formatDuration(elapsedSeconds(session, now))}
    </Text>
  );
}

function PlanView({ plan, techniques }: { plan: SessionPlan; techniques: Technique[] }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // "Start" on the list of plans opens the plan already started.
  const [session, setSession] = useState<PlanSession | null>(() => {
    const kept = loadPlanSession(plan.id);
    if (kept || params.get("start") !== "1") return kept;
    const started = startPlanSession(plan);
    savePlanSession(started);
    return started;
  });
  const [finishing, setFinishing] = useState(false);
  const byId = useMemo(() => new Map(techniques.map((t) => [t.id, t])), [techniques]);

  const update = (next: PlanSession | null) => {
    setSession(next);
    if (next) savePlanSession(next);
    else clearPlanSession(plan.id);
  };
  useEffect(() => {
    if (params.has("start")) setParams({}, { replace: true });
  }, [params, setParams]);

  const doneCount = session ? plan.items.filter((i) => session.done[i.id]).length : 0;
  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/martial-arts/techniques?tab=plans" label="Class plans" />
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <div style={{ minWidth: 0 }}>
            <Title order={2}>{plan.name}</Title>
            <Text size="sm" c="dimmed">
              {[
                `${plan.items.length} ${plan.items.length === 1 ? "block" : "blocks"}`,
                plan.minutes ? `${plan.minutes} min` : null,
                plan.last_used ? `last ${formatDayLabel(plan.last_used)}, ${plan.times_used}× in all` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </div>
          <Button
            component={Link}
            to={`/martial-arts/plans/${plan.id}/edit`}
            variant="default"
            size="xs"
            leftSection={<IconEdit size={14} />}
            style={{ flexShrink: 0 }}
          >
            Edit
          </Button>
        </Group>

        {session ? (
          <Paper withBorder radius="md" p="sm" style={{ position: "sticky", top: "calc(56px + env(safe-area-inset-top, 0px) + 8px)", zIndex: 2 }}>
            <Group justify="space-between" wrap="nowrap">
              <div>
                <Elapsed session={session} />
                <Text size="xs" c="dimmed">
                  {doneCount} of {plan.items.length} done
                </Text>
              </div>
              <Group gap="xs" wrap="nowrap">
                <Button variant="subtle" color="red" size="xs" onClick={() => update(null)}>
                  Discard
                </Button>
                <Button onClick={() => setFinishing(true)}>Finish</Button>
              </Group>
            </Group>
          </Paper>
        ) : (
          <Group grow>
            <Button leftSection={<IconPlayerPlay size={18} />} onClick={() => update(startPlanSession(plan))}>
              Start
            </Button>
            <Button variant="default" onClick={() => setFinishing(true)}>
              Log it afterwards
            </Button>
          </Group>
        )}

        {plan.items.map((item, index) => {
          const technique = item.technique_id ? byId.get(item.technique_id) : undefined;
          const title = technique?.name ?? item.title ?? "A deleted technique";
          const done = Boolean(session?.done[item.id]);
          return (
            <Card key={item.id} withBorder padding="sm" component="section" aria-label={title} style={{ opacity: done ? 0.7 : 1 }}>
              <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
                <Group gap="xs" wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
                  {session ? (
                    <Checkbox
                      size="md"
                      mt={2}
                      checked={done}
                      aria-label={`Done: ${title}`}
                      onChange={(e) => update({ ...session, done: { ...session.done, [item.id]: e.currentTarget.checked } })}
                    />
                  ) : (
                    <Text size="sm" c="dimmed" mt={2} w={20} ta="right" style={{ flexShrink: 0 }}>
                      {index + 1}
                    </Text>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <Group gap={6} wrap="nowrap">
                      {technique ? (
                        <Anchor component={Link} to={`/martial-arts/techniques/${technique.id}`} fw={600} truncate>
                          {title}
                        </Anchor>
                      ) : (
                        <Text fw={600} truncate>
                          {title}
                        </Text>
                      )}
                      <LevelBadge level={technique?.level} />
                    </Group>
                    <Text size="xs" c="dimmed">
                      {blockLabel(item.block)}
                    </Text>
                  </div>
                </Group>
                {item.minutes && (
                  <Badge variant="light" color="gray" style={{ flexShrink: 0 }}>
                    {item.minutes} min
                  </Badge>
                )}
              </Group>
              {(item.notes || technique?.notes || (technique?.links.length ?? 0) > 0) && (
                <Stack gap={6} mt="xs" pl={session ? 34 : 28}>
                  {item.notes && <NotesText text={item.notes} />}
                  {technique?.notes && (
                    <Spoiler maxHeight={88} showLabel="More" hideLabel="Less">
                      <NotesText text={technique.notes} c="dimmed" />
                    </Spoiler>
                  )}
                  {technique && <LinkList links={technique.links} />}
                </Stack>
              )}
              {session && (
                <TextInput
                  mt="xs"
                  pl={34}
                  size="xs"
                  placeholder="A note on how it went"
                  aria-label={`Note on ${title}`}
                  value={session.notes[item.id] ?? ""}
                  onChange={(e) => update({ ...session, notes: { ...session.notes, [item.id]: e.currentTarget.value } })}
                />
              )}
            </Card>
          );
        })}

        {(plan.notes || plan.links.length > 0) && (
          <Card withBorder padding="sm">
            <Text fw={600} mb={4}>
              Notes
            </Text>
            <Stack gap="xs">
              {plan.notes && <NotesText text={plan.notes} />}
              <LinkList links={plan.links} />
            </Stack>
          </Card>
        )}
      </Stack>
      <FinishModal
        opened={finishing}
        plan={plan}
        session={session}
        onClose={() => setFinishing(false)}
        onSaved={(activityId) => {
          clearPlanSession(plan.id);
          navigate(`/activities/${activityId}`, { replace: true });
        }}
      />
    </Container>
  );
}

/** Save the session: when and how long, and what it covered (what was ticked off, or, when it's
 * logged afterwards, the whole plan). */
function FinishModal({
  opened,
  plan,
  session,
  onClose,
  onSaved,
}: {
  opened: boolean;
  plan: SessionPlan;
  session: PlanSession | null;
  onClose: () => void;
  onSaved: (activityId: string) => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title="Log the session">
      {opened && <FinishForm plan={plan} session={session} onSaved={onSaved} />}
    </Modal>
  );
}

function FinishForm({
  plan,
  session,
  onSaved,
}: {
  plan: SessionPlan;
  session: PlanSession | null;
  onSaved: (activityId: string) => void;
}) {
  const create = useCreateActivity();
  const setCovered = useSetCovered();
  const started = session ? localDateAndTime(new Date(session.startedAt)) : null;
  const [date, setDate] = useState(started?.date ?? todayIso());
  const [minutes, setMinutes] = useState<number | string>(
    session ? Math.max(1, Math.round(elapsedSeconds(session) / 60)) : plan.minutes || "",
  );
  const [rpe, setRpe] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  // Logged afterwards: everything in the plan counts as covered.
  const effective: PlanSession = session ?? {
    planId: plan.id,
    activityId: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    done: Object.fromEntries(plan.items.map((i) => [i.id, true])),
    notes: {},
  };
  const covered = plan.items.filter((i) => effective.done[i.id]).length;
  const error = create.error ?? setCovered.error;

  async function save() {
    const { activity, covered: body } = planSessionPayload(plan, effective, {
      date,
      startTime: started && started.date === date ? started.time : null,
      minutes: minutes === "" ? null : Number(minutes),
      rpe: rpe ? Number(rpe) : null,
      notes,
    });
    const saved = await create.mutateAsync(activity);
    await setCovered.mutateAsync({ activityId: saved.id, body });
    onSaved(saved.id);
  }

  return (
    <Stack>
      {error && <Alert color="red">{error.message}</Alert>}
      <SimpleGrid cols={2}>
        <TextInput label="Day" type="date" value={date} onChange={(e) => setDate(e.currentTarget.value)} />
        <NumberInput label="Minutes" min={1} max={720} allowDecimal={false} value={minutes} onChange={setMinutes} />
      </SimpleGrid>
      <Select
        label="Effort"
        description="1 (very easy) to 10 (all out)"
        placeholder="Not rated"
        data={Array.from({ length: 10 }, (_, i) => String(i + 1))}
        value={rpe}
        onChange={setRpe}
        clearable
      />
      <Textarea label="Notes" autosize minRows={2} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
      <Text size="sm" c="dimmed">
        {covered === plan.items.length
          ? "Every block counts as covered."
          : `${covered} of ${plan.items.length} blocks count as covered: the ones ticked off.`}
      </Text>
      <Button onClick={() => void save()} loading={create.isPending || setCovered.isPending} disabled={!date}>
        Save
      </Button>
    </Stack>
  );
}
