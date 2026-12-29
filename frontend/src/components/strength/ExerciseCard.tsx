import { ActionIcon, Box, Button, Card, Group, Menu, NumberInput, Stack, Text, TextInput } from "@mantine/core";
import { IconDots, IconPlus, IconTrash } from "@tabler/icons-react";
import { formatDayLabel } from "../../lib/dates";
import type { SetValues } from "../../lib/sets";
import { weightStep, type DraftSet, type SetRun } from "../../lib/workoutDraft";
import { Tick } from "../motion/Tick";
import { SwipeToDelete } from "../SwipeToDelete";

/** The columns a set's line needs: number, last time, load (if any), count, tick. */
function columns(run: SetRun): string {
  const load = run.exercise.load !== "none";
  return ["24px", "minmax(0, 1fr)", ...(load ? ["76px"] : []), "64px", "44px"].join(" ");
}

function countLabel(run: SetRun): string {
  const side = run.exercise.per_side ? "/side" : "";
  if (run.exercise.counts === "time") return `Time${side}`;
  if (run.exercise.counts === "distance") return "Metres";
  return `Reps${side}`;
}

function loadLabel(run: SetRun): string {
  if (run.exercise.load === "level") return "Level";
  const first = run.sets[0];
  return first.implements > 1 ? `${first.values.unit} each` : first.values.unit;
}

/** "Last time: Tue, Dec 22", "Targets from the template", or nothing for sets added today. */
function previousLine(run: SetRun): string | null {
  const previous = run.sets.find((s) => s.previous)?.previous;
  if (!previous) return null;
  if (previous.kind === "target") return "Targets from the template";
  return previous.on ? `Last time: ${formatDayLabel(previous.on)}` : "Last time";
}

/**
 * One exercise's sets in a row, a line each: the set's number, what it was last time (or the
 * target), the weight and the reps, and a tick. A line slides left to delete it.
 */
export function ExerciseCard({
  run,
  missing,
  onChange,
  onToggleDone,
  onAddSet,
  onDeleteSet,
  onRemove,
}: {
  run: SetRun;
  /** Keys of sets ticked without their count. */
  missing: Set<string>;
  /** Sets changed, by their index in the workout. */
  onChange: (changes: [number, DraftSet][]) => void;
  onToggleDone: (index: number) => void;
  onAddSet: () => void;
  onDeleteSet: (index: number) => void;
  onRemove: () => void;
}) {
  const name = run.exercise.name;
  const grid = { display: "grid", gridTemplateColumns: columns(run), gap: 8, alignItems: "center" };
  const hasLoad = run.exercise.load !== "none";
  const unit = run.sets[0].values.unit;
  const step = weightStep(unit);
  // Sets still to do that have a weight: the ones "+2.5 kg" adds to.
  const toRaise = run.exercise.load === "weight" ? run.sets.filter((s) => !s.done && s.values.weight !== "") : [];
  const lastTime = run.sets.some((s) => s.previous?.kind === "last");
  const previousHeading = lastTime ? "Last time" : run.sets.some((s) => s.previous) ? "Target" : "";
  const subtitle = previousLine(run);

  function raise() {
    onChange(
      toRaise.map((set) => [
        run.start + run.sets.indexOf(set),
        { ...set, values: { ...set.values, weight: Number(set.values.weight) + step } },
      ]),
    );
  }

  return (
    <Card withBorder padding="sm" role="group" aria-label={name}>
      <Group justify="space-between" wrap="nowrap" align="flex-start" mb={6}>
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text fw={600} truncate>
            {name}
          </Text>
          {subtitle && (
            <Text size="xs" c="dimmed">
              {subtitle}
            </Text>
          )}
        </Stack>
        <Group gap={4} wrap="nowrap">
          {/* Last time's weights done again: a nudge to go up a step. */}
          {lastTime && toRaise.length > 0 && (
            <Button
              size="compact-xs"
              variant="light"
              aria-label={`Add ${step} ${unit} to the ${toRaise.length === 1 ? "set" : "sets"} left`}
              onClick={raise}
            >
              +{step} {unit}
            </Button>
          )}
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon variant="subtle" aria-label={`Options for ${name}`}>
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconPlus size={16} />} onClick={onAddSet}>
                Add a set
              </Menu.Item>
              <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={onRemove}>
                Remove {name}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>

      <Box style={grid} aria-hidden px="var(--card-padding)" mx="calc(var(--card-padding) * -1)">
        <Text size="xs" c="dimmed" ta="center">
          Set
        </Text>
        <Text size="xs" c="dimmed">
          {previousHeading}
        </Text>
        {hasLoad && (
          <Text size="xs" c="dimmed" ta="center">
            {loadLabel(run)}
          </Text>
        )}
        <Text size="xs" c="dimmed" ta="center">
          {countLabel(run)}
        </Text>
        <span />
      </Box>

      <Box mx="calc(var(--card-padding) * -1)">
        {run.sets.map((set, i) => (
          <SetLine
            key={set.key}
            number={i + 1}
            name={name}
            set={set}
            grid={grid}
            loadLabel={hasLoad ? loadLabel(run) : null}
            countLabel={countLabel(run)}
            missing={missing.has(set.key)}
            onChange={(next) => onChange([[run.start + i, next]])}
            onToggleDone={() => onToggleDone(run.start + i)}
            onDelete={() => onDeleteSet(run.start + i)}
          />
        ))}
      </Box>

      <Button variant="subtle" size="xs" leftSection={<IconPlus size={14} />} onClick={onAddSet} mt={4}>
        Add a set
      </Button>
    </Card>
  );
}

function SetLine({
  number,
  name,
  set,
  grid,
  loadLabel,
  countLabel,
  missing,
  onChange,
  onToggleDone,
  onDelete,
}: {
  number: number;
  name: string;
  set: DraftSet;
  grid: React.CSSProperties;
  loadLabel: string | null;
  countLabel: string;
  missing: boolean;
  onChange: (set: DraftSet) => void;
  onToggleDone: () => void;
  onDelete: () => void;
}) {
  const values = set.values;
  const change = (patch: Partial<SetValues>) => onChange({ ...set, values: { ...values, ...patch } });
  const field = { size: "sm" as const, styles: { input: { textAlign: "center" as const, paddingInline: 4 } } };
  const what = `set ${number} of ${name}`;
  const counts = set.exercise.counts;

  return (
    <SwipeToDelete label={`Delete ${what}`} onDelete={onDelete}>
      <Box className="ov-set-line" data-done={set.done || undefined} role="group" aria-label={`Set ${number}`}>
        <Box style={grid}>
          <Text size="sm" fw={600} ta="center" c={set.done ? "teal" : undefined}>
            {number}
          </Text>
          <Text size="sm" c="dimmed" truncate>
            {set.previous?.text ?? ""}
          </Text>
          {loadLabel !== null && set.exercise.load === "weight" && (
            <NumberInput
              {...field}
              aria-label={loadLabel}
              value={values.weight}
              onChange={(weight) => change({ weight })}
              min={0}
              decimalScale={2}
              inputMode="decimal"
              hideControls
            />
          )}
          {loadLabel !== null && set.exercise.load === "level" && (
            <TextInput
              {...field}
              aria-label={loadLabel}
              placeholder="#7"
              value={values.level}
              onChange={(event) => change({ level: event.currentTarget.value })}
            />
          )}
          {counts === "reps" && (
            <NumberInput
              {...field}
              aria-label={countLabel}
              value={values.reps}
              onChange={(reps) => change({ reps })}
              min={0}
              max={1000}
              allowDecimal={false}
              inputMode="numeric"
              hideControls
              error={missing}
            />
          )}
          {counts === "time" && (
            <TextInput
              {...field}
              aria-label={countLabel}
              placeholder="m:ss"
              value={values.duration}
              onChange={(event) => change({ duration: event.currentTarget.value })}
              // The iPhone number keypad with "." has no colon: "1.30" reads as 1:30.
              inputMode="decimal"
              error={missing}
            />
          )}
          {counts === "distance" && (
            <NumberInput
              {...field}
              aria-label={countLabel}
              value={values.distance}
              onChange={(distance) => change({ distance })}
              min={0}
              inputMode="decimal"
              hideControls
              error={missing}
            />
          )}
          <ActionIcon
            size={44}
            radius="xl"
            variant="transparent"
            aria-pressed={set.done}
            aria-label={set.done ? `${capitalised(what)} done; tap to undo` : `Mark ${what} done`}
            onClick={onToggleDone}
          >
            <Tick done={set.done} />
          </ActionIcon>
        </Box>
        {missing && (
          <Text size="xs" c="red" ta="right" pr={52}>
            {counts === "reps" ? "Reps" : counts === "time" ? "A time" : "A distance"} first
          </Text>
        )}
      </Box>
    </SwipeToDelete>
  );
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
