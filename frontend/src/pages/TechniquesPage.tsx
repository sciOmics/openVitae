import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Center,
  Chip,
  Collapse,
  Container,
  Group,
  Loader,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconChevronDown, IconChevronRight, IconClipboardText, IconPlayerPlay, IconPlus, IconSearch } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { BagWorkout, SessionPlan, Technique, TechniqueSystem } from "../api/client";
import { useBagWorkouts, useSessionPlans, useTechniques, useTechniqueSystems } from "../api/techniques";
import { BackLink } from "../components/BackLink";
import { OutlineImportModal } from "../components/techniques/OutlineImportModal";
import { LevelBadge } from "../components/techniques/TechniqueBits";
import { TechniqueFormModal } from "../components/techniques/TechniqueFormModal";
import { formatDayLabel } from "../lib/dates";
import { childrenOf, kindLabel, LEVELS } from "../lib/techniques";
import { bagSummary } from "../lib/bagTimer";
import { systemSummary } from "../lib/techniqueSystems";

type Filter = { query: string; level: string; archived: boolean };

/** Entries that match, with everything above them so they show in place. */
function visibleIds(techniques: Technique[], filter: Filter): Set<string> | null {
  const query = filter.query.trim().toLowerCase();
  if (!query && filter.level === "all" && filter.archived) return null;
  const byId = new Map(techniques.map((t) => [t.id, t]));
  const shown = new Set<string>();
  for (const technique of techniques) {
    if (!filter.archived && technique.archived) continue;
    const matches =
      (!query || technique.name.toLowerCase().includes(query) || (technique.notes ?? "").toLowerCase().includes(query)) &&
      (filter.level === "all" || technique.level === filter.level);
    if (!matches) continue;
    let current: Technique | undefined = technique;
    while (current && !shown.has(current.id)) {
      shown.add(current.id);
      current = current.parent_id ? byId.get(current.parent_id) : undefined;
    }
  }
  return shown;
}

function practicedLabel(technique: Technique): string | null {
  if (technique.practiced === 0 || !technique.last_practiced) return null;
  return `${technique.practiced}× · ${formatDayLabel(technique.last_practiced)}`;
}

function Row({
  technique,
  children,
  shown,
  depth,
  forceOpen,
}: {
  technique: Technique;
  children: Map<string | null, Technique[]>;
  shown: Set<string> | null;
  depth: number;
  forceOpen: boolean;
}) {
  const below = (children.get(technique.id) ?? []).filter((t) => (shown ? shown.has(t.id) : !t.archived));
  const [open, setOpen] = useState(depth > 0);
  const expanded = open || forceOpen;
  const practiced = practicedLabel(technique);
  return (
    <div>
      <Group gap={4} wrap="nowrap" py={4}>
        {below.length > 0 ? (
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            onClick={() => setOpen(!expanded)}
            aria-label={expanded ? `Fold ${technique.name}` : `Unfold ${technique.name}`}
          >
            {expanded ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
          </ActionIcon>
        ) : (
          <span style={{ width: 22, flexShrink: 0 }} />
        )}
        <UnstyledButton component={Link} to={`/martial-arts/techniques/${technique.id}`} style={{ minWidth: 0, flex: 1 }}>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" fw={depth === 0 ? 600 : 400} truncate c={technique.archived ? "dimmed" : undefined}>
              {technique.name}
            </Text>
            <LevelBadge level={technique.level} />
            {below.length > 0 && !expanded && (
              <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {below.length}
              </Text>
            )}
          </Group>
        </UnstyledButton>
        {(practiced || technique.kind) && (
          <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
            {practiced ?? kindLabel(technique.kind)}
          </Text>
        )}
      </Group>
      {below.length > 0 && (
        <Collapse expanded={expanded}>
          <div style={{ marginLeft: 10, paddingLeft: 12, borderLeft: "1px solid var(--mantine-color-default-border)" }}>
            {below.map((child) => (
              <Row key={child.id} technique={child} children={children} shown={shown} depth={depth + 1} forceOpen={forceOpen} />
            ))}
          </div>
        </Collapse>
      )}
    </div>
  );
}

function Library({ techniques }: { techniques: Technique[] }) {
  const [filter, setFilter] = useState<Filter>({ query: "", level: "all", archived: false });
  const [form, setForm] = useState(false);
  const [paste, setPaste] = useState(false);
  const children = useMemo(() => childrenOf(techniques), [techniques]);
  const shown = useMemo(() => visibleIds(techniques, filter), [techniques, filter]);
  const top = (children.get(null) ?? []).filter((t) => (shown ? shown.has(t.id) : !t.archived));
  const searching = Boolean(filter.query.trim()) || filter.level !== "all";

  return (
    <Stack>
      <Group gap="xs">
        <Button leftSection={<IconPlus size={18} />} onClick={() => setForm(true)}>
          Add
        </Button>
        <Button variant="default" leftSection={<IconClipboardText size={18} />} onClick={() => setPaste(true)}>
          Paste notes
        </Button>
      </Group>
      {techniques.length === 0 ? (
        <Text c="dimmed" ta="center" py="xl">
          Keep your positions, techniques and drills here, with your notes and videos. Add them one
          at a time, or paste the notes you already keep: headings become positions, and the lines
          under them their techniques.
        </Text>
      ) : (
        <>
          <TextInput
            leftSection={<IconSearch size={16} />}
            placeholder="Find a technique"
            aria-label="Find a technique"
            value={filter.query}
            onChange={(event) => setFilter({ ...filter, query: event.currentTarget.value })}
          />
          <Group justify="space-between" gap="xs">
            <Chip.Group value={filter.level} onChange={(level) => setFilter({ ...filter, level: level as string })}>
              <Group gap={6}>
                <Chip value="all" size="xs">
                  All
                </Chip>
                {LEVELS.map((level) => (
                  <Chip key={level.value} value={level.value} size="xs" color={level.color}>
                    {level.label}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
            <Switch
              size="xs"
              label="Archived"
              checked={filter.archived}
              onChange={(event) => setFilter({ ...filter, archived: event.currentTarget.checked })}
            />
          </Group>
          <Card withBorder padding="sm">
            {top.length === 0 ? (
              <Text size="sm" c="dimmed">
                Nothing matches.
              </Text>
            ) : (
              top.map((technique) => (
                <Row key={technique.id} technique={technique} children={children} shown={shown} depth={0} forceOpen={searching} />
              ))
            )}
          </Card>
        </>
      )}
      <TechniqueFormModal opened={form} technique={null} techniques={techniques} onClose={() => setForm(false)} />
      <OutlineImportModal opened={paste} onClose={() => setPaste(false)} />
    </Stack>
  );
}

function planSummary(plan: SessionPlan): string {
  const parts = [`${plan.items.length} ${plan.items.length === 1 ? "block" : "blocks"}`];
  if (plan.minutes) parts.push(`${plan.minutes} min`);
  parts.push(plan.last_used ? `last ${formatDayLabel(plan.last_used)}` : "not used yet");
  return parts.join(" · ");
}

function Plans({ plans }: { plans: SessionPlan[] }) {
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const shown = plans.filter((p) => archived || !p.archived);
  return (
    <Stack>
      <Group justify="space-between">
        <Button leftSection={<IconPlus size={18} />} component={Link} to="/martial-arts/plans/new">
          New plan
        </Button>
        {plans.some((p) => p.archived) && (
          <Switch size="xs" label="Archived" checked={archived} onChange={(e) => setArchived(e.currentTarget.checked)} />
        )}
      </Group>
      {plans.length === 0 && (
        <Text c="dimmed" ta="center" py="xl">
          Plan a class or a session with friends: warm-up, the techniques to drill with your notes
          on them, and rounds. Start it on the mat to tick off each block, and it's logged with
          what you covered.
        </Text>
      )}
      {shown.map((plan) => (
        <Card key={plan.id} withBorder padding="sm">
          <Group justify="space-between" wrap="nowrap">
            <UnstyledButton component={Link} to={`/martial-arts/plans/${plan.id}`} style={{ minWidth: 0 }}>
              <Group gap={6}>
                <Text fw={600} truncate>
                  {plan.name}
                </Text>
                {plan.archived && (
                  <Badge size="xs" variant="light" color="gray">
                    Archived
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed">
                {planSummary(plan)}
              </Text>
            </UnstyledButton>
            <Button
              size="xs"
              variant="light"
              leftSection={<IconPlayerPlay size={14} />}
              onClick={() => navigate(`/martial-arts/plans/${plan.id}?start=1`)}
              style={{ flexShrink: 0 }}
            >
              Start
            </Button>
          </Group>
        </Card>
      ))}
    </Stack>
  );
}

function Systems({ systems, techniques }: { systems: TechniqueSystem[]; techniques: Technique[] }) {
  const [archived, setArchived] = useState(false);
  const byId = useMemo(() => new Map(techniques.map((t) => [t.id, t])), [techniques]);
  const shown = systems.filter((s) => archived || !s.archived);
  return (
    <Stack>
      <Group justify="space-between">
        <Button leftSection={<IconPlus size={18} />} component={Link} to="/martial-arts/systems/new">
          New system
        </Button>
        {systems.some((s) => s.archived) && (
          <Switch size="xs" label="Archived" checked={archived} onChange={(e) => setArchived(e.currentTarget.checked)} />
        )}
      </Group>
      {systems.length === 0 && (
        <Text c="dimmed" ta="center" py="xl">
          Chain techniques into a system to drill: from closed guard, an armbar; if they pull the
          elbow free, a triangle; if they posture up, an omoplata. Each step keeps its notes and
          videos from the library.
        </Text>
      )}
      {shown.map((system) => (
        <Card key={system.id} withBorder padding="sm" component={Link} to={`/martial-arts/systems/${system.id}`}>
          <Group gap={6}>
            <Text fw={600} truncate>
              {system.name}
            </Text>
            {system.archived && (
              <Badge size="xs" variant="light" color="gray">
                Archived
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed">
            {systemSummary(system, byId)}
          </Text>
        </Card>
      ))}
    </Stack>
  );
}

function BagWorkouts({ workouts }: { workouts: BagWorkout[] }) {
  const [archived, setArchived] = useState(false);
  const shown = workouts.filter((w) => archived || !w.archived);
  return (
    <Stack>
      <Group justify="space-between">
        <Button leftSection={<IconPlus size={18} />} component={Link} to="/martial-arts/bag/new">
          New bag workout
        </Button>
        {workouts.some((w) => w.archived) && (
          <Switch size="xs" label="Archived" checked={archived} onChange={(e) => setArchived(e.currentTarget.checked)} />
        )}
      </Group>
      {workouts.length === 0 && (
        <Text c="dimmed" ta="center" py="xl">
          Rounds on the bag or pads, timed, with rest between. The phone calls out what to throw
          during each round (jab; cross, hook; teep), so you react instead of counting.
        </Text>
      )}
      {shown.map((workout) => (
        <Card key={workout.id} withBorder padding="sm" component={Link} to={`/martial-arts/bag/${workout.id}`}>
          <Group gap={6}>
            <Text fw={600} truncate>
              {workout.name}
            </Text>
            {workout.archived && (
              <Badge size="xs" variant="light" color="gray">
                Archived
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed">
            {bagSummary(workout)}
          </Text>
        </Card>
      ))}
    </Stack>
  );
}

const TABS = ["library", "plans", "systems", "bag"] as const;
type Tab = (typeof TABS)[number];

/** The technique library, class plans, systems and bag workouts. */
export function TechniquesPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t === params.get("tab")) ?? "library";
  const techniques = useTechniques();
  const plans = useSessionPlans();
  const systems = useTechniqueSystems();
  const bag = useBagWorkouts();
  const error = techniques.error ?? plans.error ?? systems.error ?? bag.error;
  return (
    <Container size="sm" p={0}>
      <Stack>
        <BackLink to="/martial-arts" label="Martial arts" />
        <Title order={2}>Techniques</Title>
        <Tabs value={tab} onChange={(value) => setParams(value && value !== "library" ? { tab: value } : {}, { replace: true })}>
          <Tabs.List>
            <Tabs.Tab value="library">Library</Tabs.Tab>
            <Tabs.Tab value="plans">Class plans</Tabs.Tab>
            <Tabs.Tab value="systems">Systems</Tabs.Tab>
            <Tabs.Tab value="bag">Bag workouts</Tabs.Tab>
          </Tabs.List>
        </Tabs>
        {error && <Alert color="red">{error.message}</Alert>}
        {!techniques.data || !plans.data || !systems.data || !bag.data ? (
          <Center py="xl">
            <Loader />
          </Center>
        ) : tab === "library" ? (
          <Library techniques={techniques.data} />
        ) : tab === "plans" ? (
          <Plans plans={plans.data} />
        ) : tab === "systems" ? (
          <Systems systems={systems.data} techniques={techniques.data} />
        ) : (
          <BagWorkouts workouts={bag.data} />
        )}
        <Text size="xs" c="dimmed">
          Sessions logged from a plan or a system, or with techniques added on their page, count
          toward each technique's “×” and last date.{" "}
          <Anchor component={Link} to="/martial-arts" inherit>
            Mat time and ranks
          </Anchor>{" "}
          are under Martial arts.
        </Text>
      </Stack>
    </Container>
  );
}
