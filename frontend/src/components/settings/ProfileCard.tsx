import {
  Alert,
  Button,
  Card,
  Input,
  NumberInput,
  SegmentedControl,
  Select,
  SimpleGrid,
  Skeleton,
  Stack,
  Switch,
  Text,
  TextInput,
  type SegmentedControlProps,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import type { Profile } from "../../api/client";
import { useProfile, useUpdateProfile } from "../../api/profile";

const TIME_ZONES = Intl.supportedValuesOf("timeZone");

function feetAndInches(cm: number): string {
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)} ft ${inches % 12} in`;
}

/** A labelled set of buttons for picking one option. */
function Choice({ label, ...props }: { label: string } & SegmentedControlProps) {
  return (
    <Input.Wrapper label={label}>
      <SegmentedControl fullWidth {...props} />
    </Input.Wrapper>
  );
}

export function ProfileCard() {
  const profile = useProfile();
  if (!profile.data) return <Skeleton h={320} />;
  return <ProfileForm profile={profile.data} />;
}

function ProfileForm({ profile }: { profile: Profile }) {
  const save = useUpdateProfile();
  const form = useForm({
    mode: "controlled",
    initialValues: {
      ...profile,
      height_cm: profile.height_m ? Math.round(profile.height_m * 1000) / 10 : ("" as number | string),
      max_hr_bpm: profile.max_hr ?? ("" as number | string),
      birth_date_text: profile.birth_date ?? "",
    },
    validate: {
      display_name: (value) => (value.trim() ? null : "Enter your name"),
      height_cm: (value) =>
        value === "" || (Number(value) > 50 && Number(value) < 280) ? null : "Height in centimetres",
      max_hr_bpm: (value) =>
        value === "" || (Number(value) >= 100 && Number(value) <= 250) ? null : "Between 100 and 250",
    },
  });
  const height = form.values.height_cm;

  return (
    <Card withBorder>
      <form
        onSubmit={form.onSubmit(({ height_cm, max_hr_bpm, birth_date_text, ...values }) =>
          save.mutate(
            {
              display_name: values.display_name.trim(),
              height_m: height_cm === "" ? null : Number(height_cm) / 100,
              max_hr: max_hr_bpm === "" ? null : Number(max_hr_bpm),
              birth_date: birth_date_text || null,
              timezone: values.timezone,
              distance_unit: values.distance_unit,
              weight_unit: values.weight_unit,
              lifting_unit: values.lifting_unit,
              temperature_unit: values.temperature_unit,
              week_start: values.week_start,
              weather_lookup: values.weather_lookup,
            },
            { onSuccess: () => notifications.show({ message: "Profile saved" }) },
          ),
        )}
      >
        <Stack gap="sm">
          <Text fw={500}>Profile and units</Text>
          {save.isError && <Alert color="red">{save.error.message}</Alert>}
          <SimpleGrid cols={2}>
            <TextInput label="Name" {...form.getInputProps("display_name")} />
            <NumberInput
              label="Height (cm)"
              description={height !== "" && Number(height) > 50 ? feetAndInches(Number(height)) : "Used for BMI"}
              min={0}
              decimalScale={1}
              {...form.getInputProps("height_cm")}
            />
          </SimpleGrid>
          <SimpleGrid cols={2}>
            <NumberInput
              label="Max heart rate"
              description="For heart-rate zones"
              min={100}
              max={250}
              allowDecimal={false}
              {...form.getInputProps("max_hr_bpm")}
            />
            <TextInput
              label="Birth date"
              description="Estimates max HR if unset"
              type="date"
              {...form.getInputProps("birth_date_text")}
            />
          </SimpleGrid>
          <Select
            label="Time zone"
            description="Where “today” is for daily records and weekly totals"
            data={TIME_ZONES}
            searchable
            allowDeselect={false}
            {...form.getInputProps("timezone")}
          />
          <SimpleGrid cols={{ base: 1, xs: 2 }}>
            <Choice
              label="Distance"
              data={[
                { value: "km", label: "Kilometres" },
                { value: "mi", label: "Miles" },
              ]}
              {...form.getInputProps("distance_unit")}
            />
            <Choice
              label="Body weight"
              data={[
                { value: "kg", label: "kg" },
                { value: "lb", label: "lb" },
              ]}
              {...form.getInputProps("weight_unit")}
            />
            <Choice
              label="Lifting weights"
              data={[
                { value: "kg", label: "kg" },
                { value: "lb", label: "lb" },
              ]}
              {...form.getInputProps("lifting_unit")}
            />
            <Choice
              label="Temperature"
              data={[
                { value: "c", label: "°C" },
                { value: "f", label: "°F" },
              ]}
              {...form.getInputProps("temperature_unit")}
            />
            <Choice
              label="Weeks start on"
              data={[
                { value: "monday", label: "Monday" },
                { value: "sunday", label: "Sunday" },
              ]}
              {...form.getInputProps("week_start")}
            />
          </SimpleGrid>
          <Switch
            label="Look up the weather for activities with a route"
            description="Sends the area where you started, rounded to about 10 km, and the time to Open-Meteo"
            {...form.getInputProps("weather_lookup", { type: "checkbox" })}
          />
          <Button type="submit" loading={save.isPending}>
            Save
          </Button>
        </Stack>
      </form>
    </Card>
  );
}
