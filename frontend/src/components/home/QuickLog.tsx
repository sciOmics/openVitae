import {
  Alert,
  Anchor,
  Button,
  Chip,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconBarbell, IconNotebook, IconRun, IconScale, IconToolsKitchen2 } from "@tabler/icons-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useActivities, useActivityTypes, useCreateActivity } from "../../api/activities";
import { useLogMeasurements, useMeasurementSummary } from "../../api/measurements";
import { useTemplates } from "../../api/strength";
import { useStartWorkout } from "../../hooks/useStartWorkout";
import { useUnits } from "../../hooks/useUnits";
import { groupedTypeOptions } from "../../lib/activityTypes";
import { addDays, formatDayLabel, nowTime, todayIso } from "../../lib/dates";
import { useFeatures } from "../../lib/features";
import { mealNow } from "../../lib/food";
import { metricDisplay, formatDisplayValue } from "../../lib/metrics";
import { useShownMetrics } from "../../lib/shownMetrics";
import { parseDuration, unitToMetres } from "../../lib/units";
import { loadDraft } from "../../lib/workoutDraft";
import { RpePicker } from "../activities/RpePicker";
import { BottomSheet } from "../BottomSheet";
import { AddFood } from "../food/AddFoodModal";
import { EntryForm } from "../journal/JournalEntryModal";

type Sheet = "weigh-in" | "food" | "journal" | "activity";

function QuickButton({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <UnstyledButton
      onClick={onClick}
      className="ov-quick"
      aria-haspopup="dialog"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 4,
        padding: "10px 4px",
        borderRadius: "var(--mantine-radius-md)",
        border: "1px solid var(--mantine-color-default-border)",
        background: "var(--ov-raised, var(--mantine-color-body))",
      }}
    >
      <span style={{ color: "var(--mantine-primary-color-filled)", display: "flex" }}>{icon}</span>
      <Text size="sm" fw={500}>
        {label}
      </Text>
    </UnstyledButton>
  );
}

/** Home's row for what's logged every day, each in a sheet over Home: a weigh-in, food, a
 * journal note, an activity. */
export function QuickLog() {
  const { on } = useFeatures();
  const metrics = useShownMetrics();
  const [open, setOpen] = useState<Sheet | null>(null);
  const close = () => setOpen(null);
  const buttons: { sheet: Sheet; label: string; icon: ReactNode; shown: boolean }[] = [
    { sheet: "weigh-in", label: "Weigh-in", icon: <IconScale size={22} />, shown: metrics.shown("body_weight") },
    { sheet: "food", label: "Food", icon: <IconToolsKitchen2 size={22} />, shown: on("food") },
    { sheet: "journal", label: "Journal", icon: <IconNotebook size={22} />, shown: on("journal") },
    { sheet: "activity", label: "Activity", icon: <IconRun size={22} />, shown: true },
  ];
  const shown = buttons.filter((b) => b.shown);

  return (
    <>
      <SimpleGrid cols={shown.length} spacing="xs" role="group" aria-label="Log quickly">
        {shown.map((b) => (
          <QuickButton key={b.sheet} icon={b.icon} label={b.label} onClick={() => setOpen(b.sheet)} />
        ))}
      </SimpleGrid>
      <BottomSheet opened={open === "weigh-in"} onClose={close} title="Weigh-in">
        <WeighIn onDone={close} />
      </BottomSheet>
      <BottomSheet opened={open === "food"} onClose={close} title="Add food">
        {open === "food" && <AddFood date={todayIso()} initialMeal={mealNow()} onDone={close} />}
      </BottomSheet>
      <BottomSheet opened={open === "journal"} onClose={close} title="Journal">
        {open === "journal" && <EntryForm entry={null} onDone={close} />}
      </BottomSheet>
      <BottomSheet opened={open === "activity"} onClose={close} title="Activity">
        {open === "activity" && <QuickActivity onDone={close} />}
      </BottomSheet>
    </>
  );
}

/** Today's weight and body fat, with the last weigh-in to go by. Kept on the phone without a
 * connection, like any weigh-in. */
function WeighIn({ onDone }: { onDone: () => void }) {
  const units = useUnits();
  const create = useLogMeasurements();
  const summary = useMeasurementSummary();
  const weight = metricDisplay("body_weight", units.mass);
  const last = summary.data?.find((m) => m.metric === "body_weight");
  // Body fat only while it's tracked.
  const withFat = useShownMetrics().shown("body_fat");
  const form = useForm({
    mode: "controlled",
    initialValues: { weight: "" as number | string, bodyFat: "" as number | string },
    validate: {
      weight: (value, values) => (value === "" && values.bodyFat === "" ? "Enter your weight" : null),
    },
  });

  function save(values: typeof form.values) {
    const date = todayIso();
    const time = nowTime();
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const readings = [
      values.weight !== "" && { metric: "body_weight", value: weight.fromDisplay(Number(values.weight)) },
      values.bodyFat !== "" && { metric: "body_fat", value: Number(values.bodyFat) },
    ].filter((r): r is { metric: string; value: number } => Boolean(r));
    const label = [values.weight !== "" && `${values.weight} ${weight.unit}`, values.bodyFat !== "" && `${values.bodyFat}% body fat`]
      .filter(Boolean)
      .join(", ");
    create.mutate(
      { readings: readings.map((r) => ({ ...r, date, time, timezone })), label: `Weigh-in: ${label}` },
      {
        onSuccess: ({ kept }) => {
          notifications.show({
            message: kept ? "Weigh-in saved on this phone: it's sent once you're back online" : "Weigh-in saved",
          });
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={form.onSubmit(save)}>
      <Stack>
        {create.isError && <Alert color="red">{create.error.message}</Alert>}
        <SimpleGrid cols={withFat ? 2 : 1}>
          <NumberInput
            label={`Weight (${weight.unit})`}
            decimalScale={1}
            inputMode="decimal"
            hideControls
            data-autofocus
            {...form.getInputProps("weight")}
          />
          {withFat && (
            <NumberInput label="Body fat (%)" decimalScale={1} inputMode="decimal" hideControls {...form.getInputProps("bodyFat")} />
          )}
        </SimpleGrid>
        {last && (
          <Text size="sm" c="dimmed">
            Last: {formatDisplayValue(Number(weight.toDisplay(last.latest_value).toFixed(weight.decimals)), weight)},{" "}
            {lastDay(last.latest_date)}
          </Text>
        )}
        <Button type="submit" loading={create.isPending}>
          Save weigh-in
        </Button>
        <Anchor component={Link} to="/body" size="sm" ta="center">
          Another day, or another measurement
        </Anchor>
      </Stack>
    </form>
  );
}

/** Start a workout, or log what was done in a few taps: the kind (the usual ones first), how
 * long, how far and how hard. The full form has the rest. */
function QuickActivity({ onDone }: { onDone: () => void }) {
  const units = useUnits();
  const types = useActivityTypes();
  const activities = useActivities();
  const templates = useTemplates();
  const { start, starting } = useStartWorkout();
  const create = useCreateActivity();
  const [inProgress] = useState(() => loadDraft("new"));
  const upNext = templates.data?.find((t) => t.up_next && !t.archived);
  // The kinds logged most lately, for one tap.
  const usual = [...new Set((activities.data ?? []).slice(0, 30).map((a) => a.type))].slice(0, 4);
  const form = useForm({
    mode: "controlled",
    initialValues: {
      type: usual[0] ?? "run",
      duration: "",
      distance: "" as number | string,
      rpe: null as number | null,
    },
    validate: {
      duration: (value) => (!value.trim() || parseDuration(value) !== null ? null : "Use mm:ss or h:mm:ss"),
    },
  });
  const type = types.data?.find((t) => t.key === form.values.type);
  const hasDistance = type?.has_distance ?? false;

  function save(values: typeof form.values) {
    create.mutate(
      {
        type: values.type,
        date: todayIso(),
        start_time: null,
        duration_s: parseDuration(values.duration),
        distance_m: hasDistance && values.distance !== "" ? unitToMetres(Number(values.distance), units.distance) : null,
        rpe: values.rpe,
        extra: {},
      },
      {
        onSuccess: () => {
          notifications.show({ message: `${type?.name ?? "Activity"} logged` });
          onDone();
        },
      },
    );
  }

  return (
    <Stack>
      {inProgress ? (
        <Button component={Link} to="/workouts/session" leftSection={<IconBarbell size={18} />} onClick={onDone}>
          Resume {inProgress.title}
        </Button>
      ) : upNext ? (
        <Button onClick={() => void start(upNext)} loading={starting === upNext.id} leftSection={<IconBarbell size={18} />}>
          Start {upNext.name}
        </Button>
      ) : (
        <Button component={Link} to="/workouts" variant="default" leftSection={<IconBarbell size={18} />} onClick={onDone}>
          Start a workout
        </Button>
      )}
      <form onSubmit={form.onSubmit(save)}>
        <Stack gap="sm">
          <Text fw={600} size="sm">
            Or log one done today
          </Text>
          {create.isError && <Alert color="red">{create.error.message}</Alert>}
          {usual.length > 1 && (
            <Chip.Group value={form.values.type} onChange={(value) => form.setFieldValue("type", value as string)}>
              <Group gap={6}>
                {usual.map((key) => (
                  <Chip key={key} value={key} size="sm">
                    {types.data?.find((t) => t.key === key)?.name ?? key}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          )}
          <Select
            label="Type"
            data={groupedTypeOptions(types.data ?? [], form.values.type)}
            searchable
            allowDeselect={false}
            {...form.getInputProps("type")}
          />
          <SimpleGrid cols={hasDistance ? 2 : 1}>
            <TextInput label="Duration" placeholder="mm:ss or h:mm:ss" inputMode="decimal" {...form.getInputProps("duration")} />
            {hasDistance && (
              <NumberInput
                label={`Distance (${units.distance})`}
                min={0}
                decimalScale={2}
                inputMode="decimal"
                hideControls
                {...form.getInputProps("distance")}
              />
            )}
          </SimpleGrid>
          <RpePicker value={form.values.rpe} onChange={(value) => form.setFieldValue("rpe", value)} />
          <Button type="submit" loading={create.isPending}>
            Log activity
          </Button>
          <Anchor component={Link} to="/activities/new" size="sm" ta="center" onClick={onDone}>
            More details: start time, heart rate, gear…
          </Anchor>
        </Stack>
      </form>
    </Stack>
  );
}

/** "today", "yesterday", or "on Tue, Dec 29": when the last reading was taken. */
function lastDay(iso: string): string {
  const today = todayIso();
  if (iso === today) return "today";
  if (iso === addDays(today, -1)) return "yesterday";
  return `on ${formatDayLabel(iso, today)}`;
}
