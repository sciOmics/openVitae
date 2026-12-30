import {
  Alert,
  Button,
  Card,
  Checkbox,
  Group,
  PasswordInput,
  SimpleGrid,
  Skeleton,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { IconRefresh } from "@tabler/icons-react";
import { useState } from "react";
import type { GarminItem, GarminStatus } from "../../api/client";
import {
  useForgetGarminItems,
  useGarmin,
  useGarminCode,
  useGarminLogin,
  useGarminSync,
  useUnlinkGarmin,
  useUpdateGarmin,
} from "../../api/garmin";
import { formatAgo, formatDayLabel } from "../../lib/dates";
import { CardTitle } from "./CardTitle";

/** Sign in to Garmin Connect: email and password, sent to Garmin and not kept. */
function SignInForm({ again }: { again: boolean }) {
  const login = useGarminLogin();
  const form = useForm({
    mode: "controlled",
    initialValues: { email: "", password: "" },
    validate: {
      email: (value) => (value.includes("@") ? null : "Your Garmin Connect email"),
      password: (value) => (value ? null : "Your Garmin Connect password"),
    },
  });
  return (
    <form onSubmit={form.onSubmit((values) => login.mutate(values))}>
      <Stack gap="sm">
        {login.isError && <Alert color="red">{login.error.message}</Alert>}
        <TextInput
          label="Garmin Connect email"
          type="email"
          autoComplete="off"
          {...form.getInputProps("email")}
        />
        <PasswordInput
          label="Garmin Connect password"
          autoComplete="off"
          {...form.getInputProps("password")}
        />
        <Text size="xs" c="dimmed">
          Your password goes to Garmin to sign in and isn't stored: openVitae keeps only the
          sign-in Garmin gives back.
        </Text>
        <Button type="submit" loading={login.isPending}>
          {again ? "Sign in again" : "Link Garmin Connect"}
        </Button>
      </Stack>
    </form>
  );
}

function CodeForm() {
  const code = useGarminCode();
  const unlink = useUnlinkGarmin();
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        code.mutate(value.trim());
      }}
    >
      <Stack gap="sm">
        <Text size="sm">
          Garmin sent you a security code (by email, or in the Garmin Connect app). Enter it to
          finish linking.
        </Text>
        {code.isError && <Alert color="red">{code.error.message}</Alert>}
        <TextInput
          label="Security code"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={value}
          onChange={(event) => setValue(event.currentTarget.value)}
        />
        <Group>
          <Button type="submit" loading={code.isPending} disabled={value.trim().length < 4}>
            Confirm
          </Button>
          <Button variant="subtle" onClick={() => unlink.mutate()} loading={unlink.isPending}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function syncLine(status: GarminStatus): string {
  if (status.syncing) return "Syncing now…";
  const parts = [
    status.last_sync_at ? `Last synced ${formatAgo(status.last_sync_at)}` : "Not synced yet",
    `${status.activities_fetched} ${status.activities_fetched === 1 ? "activity" : "activities"} fetched`,
  ];
  return parts.join(" · ");
}

function History({ status }: { status: GarminStatus }) {
  const update = useUpdateGarmin();
  const [from, setFrom] = useState(status.history_from ?? "");
  const reached = [status.activities_history_to, status.wellness_history_to]
    .filter((d): d is string => Boolean(d))
    .sort()[0];
  const done = Boolean(status.history_from && reached && reached <= status.history_from);
  return (
    <Stack gap={6}>
      <Text size="sm" fw={500}>
        History
      </Text>
      <Text size="sm" c="dimmed">
        {status.history_from
          ? done
            ? `Fetched back to ${formatDayLabel(status.history_from)}.`
            : `Fetching back to ${formatDayLabel(status.history_from)}, a batch at each sync${
                reached ? ` (so far back to ${formatDayLabel(reached)})` : ""
              }.`
          : "Only new activities and days are fetched."}
      </Text>
      <Group align="flex-end" gap="xs">
        <TextInput
          label="Fetch history since"
          type="date"
          value={from}
          onChange={(event) => setFrom(event.currentTarget.value)}
          style={{ flex: 1 }}
        />
        <Button
          variant="default"
          loading={update.isPending}
          disabled={!from || from === status.history_from}
          onClick={() => update.mutate({ history_from: from })}
        >
          Save
        </Button>
      </Group>
      {update.isError && <Alert color="red">{update.error.message}</Alert>}
    </Stack>
  );
}

// What Garmin can bring in, each of which can be left out.
const DAILY_ITEMS: [GarminItem, string][] = [
  ["resting_hr", "Resting heart rate"],
  ["hrv", "HRV"],
  ["sleep_duration", "Sleep"],
  ["sleep_score", "Sleep score"],
  ["steps", "Steps"],
  ["energy_out", "Energy burned"],
  ["stress", "Stress"],
  ["body_battery", "Body Battery"],
  ["vo2max", "VO2 max"],
  ["training_readiness", "Readiness"],
];
const TRAINING_ITEMS: [GarminItem, string][] = [
  ["training_status", "Training status"],
  ["race_predictions", "Race predictions"],
];
const ITEM_LABELS = new Map([...DAILY_ITEMS, ...TRAINING_ITEMS]);

/** "Stress (412 days)", or just "Training status" for something kept as one. */
function keptLabel(item: GarminItem, count: number): string {
  const label = ITEM_LABELS.get(item) ?? item;
  if (item === "training_status" || item === "race_predictions") return label;
  return `${label} (${count} ${count === 1 ? "day" : "days"})`;
}

/** Which daily numbers, and what about your training, to bring in. */
function Choices({ status }: { status: GarminStatus }) {
  const update = useUpdateGarmin();
  const forget = useForgetGarminItems();
  // Kept here as well, so quick taps in a row each build on the last.
  const [leftOut, setLeftOut] = useState<GarminItem[]>(status.left_out);
  const [confirming, setConfirming] = useState(false);
  const kept = status.left_out.filter((item) => (status.fetched[item] ?? 0) > 0);

  function toggle(item: GarminItem, bringIn: boolean) {
    const next = bringIn ? leftOut.filter((i) => i !== item) : [...leftOut, item];
    setLeftOut(next);
    update.mutate({ left_out: next });
  }

  function boxes(items: [GarminItem, string][]) {
    return (
      <SimpleGrid cols={2} spacing="xs" verticalSpacing={8}>
        {items.map(([item, label]) => (
          <Checkbox
            key={item}
            label={label}
            checked={!leftOut.includes(item)}
            onChange={(event) => toggle(item, event.currentTarget.checked)}
          />
        ))}
      </SimpleGrid>
    );
  }

  return (
    <Stack gap={8} pl="xl" role="group" aria-label="What to bring in">
      <Text size="sm" c="dimmed">
        Untick what you don't want. Something you turn back on comes in from then on; fetch
        history below to fill in the days before.
      </Text>
      {boxes(DAILY_ITEMS)}
      <Text size="sm" fw={500} mt={4}>
        About your training
      </Text>
      {boxes(TRAINING_ITEMS)}
      {update.isError && <Alert color="red">{update.error.message}</Alert>}
      {kept.length > 0 && (
        <Stack gap={6} mt={4}>
          <Text size="sm">
            Left out, but already brought in: {kept.map((i) => keptLabel(i, status.fetched[i] ?? 0)).join(", ")}.
            It stays until you remove it; readings you entered yourself always stay.
          </Text>
          {forget.isError && <Alert color="red">{forget.error.message}</Alert>}
          {confirming ? (
            <Group gap="xs">
              <Button
                color="red"
                size="xs"
                loading={forget.isPending}
                onClick={() => forget.mutate(kept, { onSuccess: () => setConfirming(false) })}
              >
                Remove {kept.length === 1 ? "it" : "them"}
              </Button>
              <Button size="xs" variant="default" onClick={() => setConfirming(false)}>
                Keep
              </Button>
            </Group>
          ) : (
            <Button
              size="xs"
              variant="subtle"
              color="red"
              style={{ alignSelf: "flex-start" }}
              onClick={() => setConfirming(true)}
            >
              Remove what's already in
            </Button>
          )}
        </Stack>
      )}
    </Stack>
  );
}

function Linked({ status }: { status: GarminStatus }) {
  const sync = useGarminSync();
  const update = useUpdateGarmin();
  const unlink = useUnlinkGarmin();
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  return (
    <Stack gap="sm">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text size="sm">Linked{status.account_name ? ` as ${status.account_name}` : ""}</Text>
          <Text size="xs" c="dimmed">
            {syncLine(status)}
          </Text>
        </Stack>
        <Button
          variant="light"
          leftSection={<IconRefresh size={16} />}
          loading={status.syncing || sync.isPending}
          onClick={() => sync.mutate(undefined)}
          style={{ flexShrink: 0 }}
        >
          Sync now
        </Button>
      </Group>
      {status.last_error && (
        <Alert color="orange" title="The last sync didn't finish">
          {status.last_error}
        </Alert>
      )}
      <Switch
        label="Activities"
        description="With their routes, laps and heart rate, from the original files"
        checked={status.sync_activities}
        onChange={(event) => update.mutate({ sync_activities: event.currentTarget.checked })}
      />
      <Switch
        label="Daily numbers"
        description="Resting heart rate, HRV, sleep, steps, stress, Body Battery, VO2 max, readiness, and what Garmin says about your training"
        checked={status.sync_wellness}
        onChange={(event) => update.mutate({ sync_wellness: event.currentTarget.checked })}
      />
      {status.sync_wellness && <Choices status={status} />}
      <History key={status.history_from ?? "none"} status={status} />
      {confirmUnlink ? (
        <Group gap="xs">
          <Button color="red" loading={unlink.isPending} onClick={() => unlink.mutate()}>
            Unlink
          </Button>
          <Button variant="default" onClick={() => setConfirmUnlink(false)}>
            Keep it
          </Button>
        </Group>
      ) : (
        <Button
          variant="subtle"
          color="red"
          onClick={() => setConfirmUnlink(true)}
          style={{ alignSelf: "flex-start" }}
        >
          Unlink Garmin Connect
        </Button>
      )}
      {confirmUnlink && (
        <Text size="xs" c="dimmed">
          openVitae forgets the sign-in and stops syncing. What it already fetched stays.
        </Text>
      )}
    </Stack>
  );
}

/** Linking Garmin Connect, and how syncing with it is going. */
export function GarminCard() {
  const garmin = useGarmin();
  if (!garmin.data) return <Skeleton h={160} />;
  const status = garmin.data;
  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle>Garmin Connect</CardTitle>
        {status.state === "not_connected" && (
          <>
            <Text size="sm" c="dimmed">
              Bring in activities from your Garmin watch, with their routes, laps and heart rate,
              and daily numbers such as resting heart rate, HRV and sleep. New ones arrive about
              once an hour.
            </Text>
            <Text size="xs" c="dimmed">
              Garmin has no official access for individuals, so this signs in the way Garmin's
              app does, and a change on Garmin's side can stop it working until openVitae is
              updated. Files exported from Garmin Connect can always be imported under
              Activities.
            </Text>
            <SignInForm again={false} />
          </>
        )}
        {status.state === "waiting_for_code" && <CodeForm />}
        {status.state === "signed_out" && (
          <>
            <Alert color="orange">
              Garmin Connect stopped accepting openVitae's sign-in. Sign in again to keep
              syncing.
            </Alert>
            <SignInForm again />
          </>
        )}
        {status.state === "connected" && <Linked status={status} />}
      </Stack>
    </Card>
  );
}
