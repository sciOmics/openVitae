import {
  Alert,
  Anchor,
  Box,
  Button,
  Card,
  Center,
  Chip,
  Container,
  Group,
  Input,
  Loader,
  NumberInput,
  Progress,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { Profile } from "../api/client";
import { useCreateGoal } from "../api/goals";
import { useCreateMeasurements } from "../api/measurements";
import { useProfile, useUpdateProfile } from "../api/profile";
import { SchemeControl } from "../components/SchemeControl";
import { Choice } from "../components/settings/Choice";
import { todayIso } from "../lib/dates";
import { FEATURES } from "../lib/features";
import { unitToKg } from "../lib/units";

const TIME_ZONES = Intl.supportedValuesOf("timeZone");
const STEPS = ["How you measure", "What you track", "About you", "A goal", "Where your data comes from"];

const blank = (value: number | string) => value === "" || value === null;

/** The first steps after setup: units, a few facts, a goal, and where data comes from. Each step
 * is saved as it's left; all of it can be changed later in Settings and Goals. */
export function WelcomePage() {
  const profile = useProfile();
  if (!profile.data) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  return <Welcome profile={profile.data} />;
}

function Welcome({ profile }: { profile: Profile }) {
  const navigate = useNavigate();
  const save = useUpdateProfile();
  const weigh = useCreateMeasurements();
  const createGoal = useCreateGoal();
  const [step, setStep] = useState(0);
  const [units, setUnits] = useState({
    timezone: profile.timezone,
    distance_unit: profile.distance_unit,
    weight_unit: profile.weight_unit,
    lifting_unit: profile.lifting_unit,
    temperature_unit: profile.temperature_unit,
    week_start: profile.week_start,
  });
  const [shown, setShown] = useState<string[]>(() =>
    FEATURES.map((f) => f.key).filter((key) => !profile.hidden_features.includes(key)),
  );
  const [about, setAbout] = useState({
    birth_date: profile.birth_date ?? "",
    height_cm: (profile.height_m ? Math.round(profile.height_m * 1000) / 10 : "") as number | string,
    max_hr: (profile.max_hr ?? "") as number | string,
    weight: "" as number | string,
  });
  const [goal, setGoal] = useState({
    direction: "at_most" as "at_most" | "at_least",
    target: "" as number | string,
    by: "",
  });
  const error = save.error ?? weigh.error ?? createGoal.error;
  const unit = units.weight_unit;
  const busy = save.isPending || weigh.isPending || createGoal.isPending;

  // Done (or skipped) for good: Home stops sending you here.
  function finish(to: string) {
    save.mutate({ onboarded: true }, { onSuccess: () => navigate(to) });
  }

  function next() {
    const onSuccess = () => setStep((s) => s + 1);
    if (step === 0) {
      save.mutate(units, { onSuccess });
    } else if (step === 1) {
      const hidden_features = FEATURES.map((f) => f.key).filter((key) => !shown.includes(key));
      save.mutate({ hidden_features }, { onSuccess });
    } else if (step === 2) {
      const facts = {
        birth_date: about.birth_date || null,
        height_m: blank(about.height_cm) ? null : Number(about.height_cm) / 100,
        max_hr: blank(about.max_hr) ? null : Number(about.max_hr),
      };
      save.mutate(facts, {
        onSuccess: () => {
          if (blank(about.weight)) return onSuccess();
          const value = unitToKg(Number(about.weight), unit);
          weigh.mutate([{ metric: "body_weight", value, date: todayIso() }], { onSuccess });
        },
      });
    } else if (step === 3 && !blank(goal.target)) {
      const target = Number(goal.target);
      createGoal.mutate(
        {
          title: `Body weight ${goal.direction === "at_most" ? "down" : "up"} to ${target} ${unit}`,
          kind: "metric",
          metric: "body_weight",
          direction: goal.direction,
          target_value: unitToKg(target, unit),
          target_date: goal.by || null,
          archived: false,
        },
        { onSuccess },
      );
    } else {
      onSuccess();
    }
  }

  const heightValid = blank(about.height_cm) || (Number(about.height_cm) > 50 && Number(about.height_cm) < 280);
  const maxHrValid = blank(about.max_hr) || (Number(about.max_hr) >= 100 && Number(about.max_hr) <= 250);

  return (
    <Container size="xs" p={0}>
      <Stack>
        <Group justify="space-between" align="flex-start">
          <div>
            <Title order={2}>Welcome</Title>
            <Text size="sm" c="dimmed">
              Step {step + 1} of {STEPS.length}: {STEPS[step]}
            </Text>
          </div>
          <Anchor component="button" type="button" size="sm" onClick={() => finish("/")}>
            Skip for now
          </Anchor>
        </Group>
        <Progress value={((step + 1) / STEPS.length) * 100} size="sm" aria-label="How far along" />
        {error && <Alert color="red">{error.message}</Alert>}

        {step === 0 && (
          <Stack gap="sm">
            <Select
              label="Time zone"
              description="Where “today” is for daily records and weekly totals"
              data={TIME_ZONES}
              searchable
              allowDeselect={false}
              value={units.timezone}
              onChange={(value) => value && setUnits((u) => ({ ...u, timezone: value }))}
            />
            <SimpleGrid cols={{ base: 1, xs: 2 }}>
              <Choice
                label="Distance"
                data={[
                  { value: "km", label: "Kilometres" },
                  { value: "mi", label: "Miles" },
                ]}
                value={units.distance_unit}
                onChange={(value) => setUnits((u) => ({ ...u, distance_unit: value as "km" | "mi" }))}
              />
              <Choice
                label="Body weight"
                data={[
                  { value: "kg", label: "kg" },
                  { value: "lb", label: "lb" },
                ]}
                value={units.weight_unit}
                onChange={(value) => setUnits((u) => ({ ...u, weight_unit: value as "kg" | "lb" }))}
              />
              <Choice
                label="Lifting weights"
                data={[
                  { value: "kg", label: "kg" },
                  { value: "lb", label: "lb" },
                ]}
                value={units.lifting_unit}
                onChange={(value) => setUnits((u) => ({ ...u, lifting_unit: value as "kg" | "lb" }))}
              />
              <Choice
                label="Temperature"
                data={[
                  { value: "c", label: "°C" },
                  { value: "f", label: "°F" },
                ]}
                value={units.temperature_unit}
                onChange={(value) => setUnits((u) => ({ ...u, temperature_unit: value as "c" | "f" }))}
              />
              <Choice
                label="Weeks start on"
                data={[
                  { value: "monday", label: "Monday" },
                  { value: "sunday", label: "Sunday" },
                ]}
                value={units.week_start}
                onChange={(value) => setUnits((u) => ({ ...u, week_start: value as "monday" | "sunday" }))}
              />
            </SimpleGrid>
            <Input.Wrapper label="Light or dark" description="On this device; Settings has themes too">
              <Box mt={6}>
                <SchemeControl />
              </Box>
            </Input.Wrapper>
          </Stack>
        )}

        {step === 1 && (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              Workouts, activities and your weight are always here. Pick what else you track, and
              start small if you like: Settings → Screens turns more on at any time, along with
              measurements such as body fat and waist.
            </Text>
            <Chip.Group multiple value={shown} onChange={setShown}>
              <Group gap="xs">
                {FEATURES.map((feature) => (
                  <Chip key={feature.key} value={feature.key}>
                    {feature.label}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Stack>
        )}

        {step === 2 && (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              All optional. They make heart-rate zones, BMI and your weight trend work from the start.
            </Text>
            <SimpleGrid cols={2}>
              <TextInput
                label="Birth date"
                description="Estimates max heart rate"
                type="date"
                value={about.birth_date}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setAbout((a) => ({ ...a, birth_date: value }));
                }}
              />
              <NumberInput
                label="Max heart rate"
                description="If you know it"
                min={100}
                max={250}
                allowDecimal={false}
                value={about.max_hr}
                onChange={(value) => setAbout((a) => ({ ...a, max_hr: value }))}
                error={maxHrValid ? null : "Between 100 and 250"}
              />
              <NumberInput
                label="Height (cm)"
                min={0}
                decimalScale={1}
                value={about.height_cm}
                onChange={(value) => setAbout((a) => ({ ...a, height_cm: value }))}
                error={heightValid ? null : "Height in centimetres"}
              />
              <NumberInput
                label={`Weight today (${unit})`}
                min={0}
                max={unit === "kg" ? 400 : 880}
                decimalScale={1}
                value={about.weight}
                onChange={(value) => setAbout((a) => ({ ...a, weight: value }))}
              />
            </SimpleGrid>
          </Stack>
        )}

        {step === 3 && (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              Optional: a body weight to reach. Goals for a distance, a race time or a lift are in Goals,
              whenever you like.
            </Text>
            <SegmentedControl
              data={[
                { value: "at_most", label: "Down to" },
                { value: "at_least", label: "Up to" },
              ]}
              value={goal.direction}
              onChange={(value) => setGoal((g) => ({ ...g, direction: value as "at_most" | "at_least" }))}
            />
            <SimpleGrid cols={2}>
              <NumberInput
                label={`Body weight (${unit})`}
                min={0}
                max={unit === "kg" ? 400 : 880}
                decimalScale={1}
                value={goal.target}
                onChange={(value) => setGoal((g) => ({ ...g, target: value }))}
              />
              <TextInput
                label="By"
                description="Optional"
                type="date"
                value={goal.by}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setGoal((g) => ({ ...g, by: value }));
                }}
              />
            </SimpleGrid>
          </Stack>
        )}

        {step === 4 && (
          <Stack gap="sm">
            <Text size="sm">
              openVitae fills in from your watch and your files, as well as what you log here. Now or
              later:
            </Text>
            <Card withBorder padding="sm">
              <Text fw={500}>Settings</Text>
              <Text size="sm" c="dimmed" mb="xs">
                Connect Garmin Connect, turn on two-factor sign-in, or restore an export from another
                server.
              </Text>
              <Button variant="default" onClick={() => finish("/settings")} loading={save.isPending}>
                Open Settings
              </Button>
            </Card>
            <Card withBorder padding="sm">
              <Text fw={500}>Activities</Text>
              <Text size="sm" c="dimmed" mb="xs">
                Import FIT, GPX or TCX files from a watch or another app, or a whole account export.
              </Text>
              <Button variant="default" onClick={() => finish("/activities")} loading={save.isPending}>
                Import files
              </Button>
            </Card>
          </Stack>
        )}

        <Group justify="space-between">
          <Button variant="default" disabled={step === 0 || busy} onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button onClick={next} loading={busy} disabled={!heightValid || !maxHrValid}>
              Next
            </Button>
          ) : (
            <Button onClick={() => finish("/")} loading={save.isPending}>
              Finish
            </Button>
          )}
        </Group>
      </Stack>
    </Container>
  );
}
