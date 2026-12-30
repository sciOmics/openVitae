import {
  Alert,
  Autocomplete,
  Button,
  Center,
  Collapse,
  Container,
  Group,
  Loader,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  useActivities,
  useActivity,
  useActivityTypes,
  useCreateActivity,
  useDeleteActivity,
  useUpdateActivity,
} from "../api/activities";
import type { Activity, ActivityInput, ActivityType, Gear } from "../api/client";
import { useGear } from "../api/gear";
import { RpePicker } from "../components/activities/RpePicker";
import { WorkoutSetsCard } from "../components/strength/WorkoutSetsCard";
import { useUnits } from "../hooks/useUnits";
import { groupedTypeOptions } from "../lib/activityTypes";
import { matExtras, withMatExtras, type MatExtras } from "../lib/matSession";
import { todayIso } from "../lib/dates";
import {
  celsiusToUnit,
  formatDuration,
  formatPace,
  metresToUnit,
  parseDuration,
  roundTo,
  temperatureSymbol,
  unitToCelsius,
  unitToMetres,
} from "../lib/units";

type Units = ReturnType<typeof useUnits>;
type Terrain = NonNullable<ActivityInput["terrain"]>;
// Mantine number inputs hold "" when empty.
type NumberField = number | string;

type FormValues = {
  type: string;
  date: string;
  start_time: string;
  title: string;
  duration: string;
  distance: NumberField;
  rpe: number | null;
  avg_hr: NumberField;
  max_hr: NumberField;
  recovery_hr: NumberField;
  avg_cadence: NumberField;
  elevation_gain_m: NumberField;
  calories: NumberField;
  temperature: NumberField;
  humidity_pct: NumberField;
  terrain: Terrain | null;
  location: string;
  gear_id: string | null;
  notes: string;
  // Martial arts: rounds and their length, and minutes sparring and drilling.
  rounds: NumberField;
  round_length: string;
  sparring: NumberField;
  drilling: NumberField;
};

const TERRAINS: { value: Terrain; label: string }[] = [
  { value: "road", label: "Road" },
  { value: "gravel", label: "Gravel or dirt road" },
  { value: "trail", label: "Trail" },
  { value: "track", label: "Track" },
  { value: "treadmill", label: "Treadmill" },
  { value: "mixed", label: "Mixed" },
];

const DETAIL_FIELDS = [
  "avg_hr",
  "max_hr",
  "recovery_hr",
  "avg_cadence",
  "elevation_gain_m",
  "calories",
] as const;

const asNumber = (value: NumberField): number | null => (value === "" ? null : Number(value));

function defaultGearFor(type: string, gear: Gear[]): string | null {
  return gear.find((g) => !g.retired_on && g.default_for.includes(type))?.id ?? null;
}

function emptyValues(type: string, gear: Gear[]): FormValues {
  return {
    type,
    date: todayIso(),
    start_time: "",
    title: "",
    duration: "",
    distance: "",
    rpe: null,
    avg_hr: "",
    max_hr: "",
    recovery_hr: "",
    avg_cadence: "",
    elevation_gain_m: "",
    calories: "",
    temperature: "",
    humidity_pct: "",
    terrain: null,
    location: "",
    gear_id: defaultGearFor(type, gear),
    notes: "",
    rounds: "",
    round_length: "",
    sparring: "",
    drilling: "",
  };
}

/**
 * A new activity can arrive pre-filled from a link, e.g. "Log" on a planned workout:
 * ``?type=run&date=2026-10-09&title=Tempo&back=/plan``.
 */
function presetValues(params: URLSearchParams, types: ActivityType[], gear: Gear[]): FormValues {
  const type = params.get("type");
  const date = params.get("date");
  const values = emptyValues(types.some((t) => t.key === type) ? type! : "run", gear);
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) values.date = date;
  values.title = params.get("title")?.slice(0, 200) ?? "";
  return values;
}

/** Where to go after saving: a ``back`` path within the app, else ``fallback``. */
function returnPath(params: URLSearchParams, fallback: string): string {
  const back = params.get("back");
  return back?.startsWith("/") && !back.startsWith("//") ? back : fallback;
}

function valuesFrom(activity: Activity, units: Units): FormValues {
  const orEmpty = (value: number | null) => value ?? "";
  return {
    type: activity.type,
    date: activity.date,
    start_time: activity.start_time?.slice(0, 5) ?? "",
    title: activity.title ?? "",
    duration: activity.duration_s != null ? formatDuration(activity.duration_s) : "",
    distance:
      activity.distance_m != null ? roundTo(metresToUnit(activity.distance_m, units.distance), 2) : "",
    rpe: activity.rpe,
    avg_hr: orEmpty(activity.avg_hr),
    max_hr: orEmpty(activity.max_hr),
    recovery_hr: orEmpty(activity.recovery_hr),
    avg_cadence: orEmpty(activity.avg_cadence),
    elevation_gain_m: orEmpty(activity.elevation_gain_m),
    calories: orEmpty(activity.calories),
    temperature:
      activity.temperature_c != null
        ? roundTo(celsiusToUnit(activity.temperature_c, units.temperature), 1)
        : "",
    humidity_pct: orEmpty(activity.humidity_pct),
    terrain: activity.terrain,
    location: activity.location ?? "",
    gear_id: activity.gear_id,
    notes: activity.notes ?? "",
    ...matValues(activity),
  };
}

function matValues(activity: Activity): Pick<FormValues, "rounds" | "round_length" | "sparring" | "drilling"> {
  const mat = matExtras(activity.extra);
  return {
    rounds: mat.rounds ?? "",
    round_length: mat.round_s != null ? formatDuration(mat.round_s) : "",
    sparring: mat.sparring_s != null ? Math.round(mat.sparring_s / 60) : "",
    drilling: mat.drilling_s != null ? Math.round(mat.drilling_s / 60) : "",
  };
}

/** A round's length: m:ss, or a plain number of minutes ("5" is five minutes). */
function roundSeconds(value: string): number | null {
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 60;
  return parseDuration(text);
}

/** The martial-arts details as extras (blanks left out). */
function matDetails(values: FormValues): MatExtras {
  const minutes = (value: NumberField) => (value === "" ? undefined : Number(value) * 60);
  return {
    rounds: values.rounds === "" ? undefined : Number(values.rounds),
    round_s: roundSeconds(values.round_length) ?? undefined,
    sparring_s: minutes(values.sparring),
    drilling_s: minutes(values.drilling),
  };
}

/** The editable fields as the API expects them (SI units, nulls for blanks). */
function toPayload(values: FormValues, units: Units, hasDistance: boolean) {
  return {
    type: values.type,
    title: values.title.trim() || null,
    date: values.date,
    start_time: values.start_time || null,
    duration_s: parseDuration(values.duration),
    distance_m:
      hasDistance && values.distance !== ""
        ? unitToMetres(Number(values.distance), units.distance)
        : null,
    rpe: values.rpe,
    avg_hr: asNumber(values.avg_hr),
    max_hr: asNumber(values.max_hr),
    recovery_hr: asNumber(values.recovery_hr),
    avg_cadence: asNumber(values.avg_cadence),
    elevation_gain_m: asNumber(values.elevation_gain_m),
    calories: asNumber(values.calories),
    temperature_c:
      values.temperature === ""
        ? null
        : unitToCelsius(Number(values.temperature), units.temperature),
    humidity_pct: asNumber(values.humidity_pct),
    terrain: hasDistance ? values.terrain : null,
    location: values.location.trim() || null,
    gear_id: values.gear_id,
    notes: values.notes.trim() || null,
  };
}

/**
 * Fields left as they were keep their stored values. The form shows them rounded (a distance to
 * two decimals, a start time to the minute), and reading that back would change them a little
 * on every save, even one that only edits the notes.
 */
function keepUnchanged(
  payload: ReturnType<typeof toPayload>,
  before: ReturnType<typeof toPayload>,
  activity: Activity,
): void {
  // (Not when the new type has no distance: then it goes.)
  if (payload.distance_m !== null && payload.distance_m === before.distance_m) {
    payload.distance_m = activity.distance_m;
  }
  if (payload.temperature_c === before.temperature_c) payload.temperature_c = activity.temperature_c;
  if (payload.start_time === before.start_time) payload.start_time = activity.start_time;
  if (payload.duration_s === before.duration_s) payload.duration_s = activity.duration_s;
}

export function ActivityFormPage() {
  const { activityId } = useParams();
  const units = useUnits();
  const types = useActivityTypes();
  const gear = useGear();
  const existing = useActivity(activityId);

  const loading =
    !units.ready || !types.data || !gear.data || (activityId !== undefined && !existing.data);
  if (existing.isError) return <Alert color="red">{existing.error.message}</Alert>;
  if (loading) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  return (
    <ActivityForm
      key={activityId ?? "new"}
      activity={existing.data}
      types={types.data!}
      gear={gear.data!}
      units={units}
    />
  );
}

function ActivityForm({
  activity,
  types,
  gear,
  units,
}: {
  activity: Activity | undefined;
  types: ActivityType[];
  gear: Gear[];
  units: Units;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const create = useCreateActivity();
  const update = useUpdateActivity();
  const remove = useDeleteActivity();
  const recent = useActivities({ limit: 200 }); // for the places you've been
  const [confirmDelete, setConfirmDelete] = useState(false);

  const initial = activity ? valuesFrom(activity, units) : presetValues(params, types, gear);
  const [showDetails, setShowDetails] = useState(
    DETAIL_FIELDS.some((field) => initial[field] !== ""),
  );
  const form = useForm<FormValues>({
    mode: "controlled",
    initialValues: initial,
    validate: {
      date: (value) => (value ? null : "Pick a date"),
      duration: (value) =>
        !value.trim() || parseDuration(value) !== null ? null : "Use mm:ss or h:mm:ss",
      round_length: (value) => {
        if (!value.trim()) return null;
        const seconds = roundSeconds(value);
        return seconds !== null && seconds >= 10 && seconds <= 3600 ? null : "Use m:ss, up to an hour";
      },
    },
  });
  const values = form.values;
  const type = types.find((t) => t.key === values.type);
  const hasDistance = type?.has_distance ?? false;
  const onTheMat = type?.category === "martial_arts";

  const seconds = parseDuration(values.duration);
  const metres = values.distance === "" ? null : unitToMetres(Number(values.distance), units.distance);
  const pace = seconds && metres ? seconds / (metres / 1000) : null;

  const gearOptions = gear
    .filter((g) => !g.retired_on || g.id === values.gear_id)
    .map((g) => ({ value: g.id, label: g.retired_on ? `${g.name} (retired)` : g.name }));
  const locations = [
    ...new Set((recent.data ?? []).map((a) => a.location).filter((l): l is string => Boolean(l))),
  ];
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error ?? remove.error;

  function changeType(next: string | null) {
    if (!next) return;
    // Swap in the new type's default gear, unless gear was picked by hand.
    const previousDefault = defaultGearFor(values.type, gear);
    if (values.gear_id === null || values.gear_id === previousDefault) {
      form.setFieldValue("gear_id", defaultGearFor(next, gear));
    }
    form.setFieldValue("type", next);
  }

  function save(formValues: FormValues) {
    const payload = toPayload(formValues, units, hasDistance);
    if (activity) keepUnchanged(payload, toPayload(initial, units, hasDistance), activity);
    const done = () => {
      notifications.show({ message: "Activity saved" });
      // An edit goes back to the activity; a new one to the list (or where it was logged from).
      navigate(returnPath(params, activity ? `/activities/${activity.id}` : "/activities"));
    };
    // Martial-arts details live in the extras; other kinds keep theirs as they are.
    const mat = onTheMat ? matDetails(formValues) : {};
    if (activity) {
      const extra = onTheMat ? { extra: withMatExtras(activity.extra, mat) } : {};
      update.mutate({ id: activity.id, body: { ...payload, ...extra } }, { onSuccess: done });
    } else {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      create.mutate({ ...payload, timezone, extra: withMatExtras({}, mat) }, { onSuccess: done });
    }
  }

  return (
    <Container size="sm" p={0}>
      <form onSubmit={form.onSubmit(save)}>
        <Stack>
          <Title order={2}>{activity ? "Edit activity" : "Log activity"}</Title>
          {error && <Alert color="red">{error.message}</Alert>}
          {activity && (type?.category === "strength" || activity.set_count > 0) && (
            <WorkoutSetsCard activity={activity} profileUnit={units.lifting} />
          )}

          <Select
            label="Type"
            data={groupedTypeOptions(types, values.type)}
            allowDeselect={false}
            value={values.type}
            onChange={changeType}
          />
          <SimpleGrid cols={2}>
            <TextInput label="Date" type="date" {...form.getInputProps("date")} />
            <TextInput label="Start time" type="time" {...form.getInputProps("start_time")} />
          </SimpleGrid>
          <TextInput
            label="Title"
            placeholder={type?.name}
            description="Optional, e.g. Upper A or Hill repeats"
            {...form.getInputProps("title")}
          />

          <SimpleGrid cols={hasDistance ? 2 : 1}>
            <TextInput
              label="Duration"
              placeholder="mm:ss or h:mm:ss"
              // The iPhone number keypad with "." has no colon: "52.17" reads as 52:17.
              inputMode="decimal"
              {...form.getInputProps("duration")}
            />
            {hasDistance && (
              <NumberInput
                label={`Distance (${units.distance})`}
                min={0}
                decimalScale={2}
                inputMode="decimal"
                {...form.getInputProps("distance")}
              />
            )}
          </SimpleGrid>
          {pace && (
            <Text size="sm" c="dimmed" mt={-8}>
              Pace {formatPace(pace, units.distance)}
            </Text>
          )}

          <RpePicker value={values.rpe} onChange={(rpe) => form.setFieldValue("rpe", rpe)} />

          {onTheMat && (
            <>
              <SimpleGrid cols={2}>
                <NumberInput label="Rounds" min={1} max={100} allowDecimal={false} {...form.getInputProps("rounds")} />
                <TextInput
                  label="Round length"
                  placeholder="m:ss"
                  inputMode="decimal"
                  {...form.getInputProps("round_length")}
                />
              </SimpleGrid>
              <SimpleGrid cols={2}>
                <NumberInput
                  label="Sparring (min)"
                  description="Positional and rolling"
                  min={0}
                  allowDecimal={false}
                  {...form.getInputProps("sparring")}
                />
                <NumberInput
                  label="Drilling (min)"
                  description="Drills and techniques"
                  min={0}
                  allowDecimal={false}
                  {...form.getInputProps("drilling")}
                />
              </SimpleGrid>
            </>
          )}

          {hasDistance && (
            <>
              <SimpleGrid cols={2}>
                <Select label="Terrain" data={TERRAINS} clearable {...form.getInputProps("terrain")} />
                <Select
                  label="Gear"
                  data={gearOptions}
                  clearable
                  placeholder={gear.length ? "None" : "Add shoes under Gear"}
                  {...form.getInputProps("gear_id")}
                />
              </SimpleGrid>
              <SimpleGrid cols={2}>
                <NumberInput
                  label={`Temperature (${temperatureSymbol(units.temperature)})`}
                  decimalScale={1}
                  {...form.getInputProps("temperature")}
                />
                <NumberInput
                  label="Humidity (%)"
                  min={0}
                  max={100}
                  {...form.getInputProps("humidity_pct")}
                />
              </SimpleGrid>
            </>
          )}
          <Autocomplete label="Location" data={locations} {...form.getInputProps("location")} />

          <UnstyledButton onClick={() => setShowDetails((open) => !open)}>
            <Group gap={4}>
              {showDetails ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
              <Text size="sm" fw={500}>
                Heart rate and more
              </Text>
            </Group>
          </UnstyledButton>
          <Collapse expanded={showDetails}>
            <SimpleGrid cols={2}>
              <NumberInput label="Average HR" min={20} max={250} {...form.getInputProps("avg_hr")} />
              <NumberInput label="Max HR" min={20} max={250} {...form.getInputProps("max_hr")} />
              <NumberInput
                label="Recovery HR"
                description="Drop after 2 min"
                min={0}
                max={200}
                {...form.getInputProps("recovery_hr")}
              />
              <NumberInput
                label="Cadence"
                description="Steps per minute"
                min={0}
                max={300}
                {...form.getInputProps("avg_cadence")}
              />
              <NumberInput
                label="Elevation gain (m)"
                min={0}
                {...form.getInputProps("elevation_gain_m")}
              />
              <NumberInput label="Calories" min={0} {...form.getInputProps("calories")} />
            </SimpleGrid>
          </Collapse>

          <Textarea
            label="Notes"
            autosize
            minRows={2}
            placeholder="How it went, how you felt, anything unusual"
            {...form.getInputProps("notes")}
          />

          <Group justify="space-between" mt="sm">
            {activity && !confirmDelete && (
              <Button variant="subtle" color="red" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            {activity && confirmDelete && (
              <Group gap="xs">
                <Button
                  color="red"
                  loading={remove.isPending}
                  onClick={() =>
                    remove.mutate(activity.id, {
                      onSuccess: () => {
                        notifications.show({ message: "Activity deleted" });
                        navigate("/activities");
                      },
                    })
                  }
                >
                  Delete it
                </Button>
                <Button variant="default" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </Group>
            )}
            <Group gap="xs" ml="auto">
              <Button variant="default" onClick={() => navigate(-1)}>
                Cancel
              </Button>
              <Button type="submit" loading={saving}>
                Save
              </Button>
            </Group>
          </Group>
        </Stack>
      </form>
    </Container>
  );
}
