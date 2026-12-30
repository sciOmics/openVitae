import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Group,
  Input,
  NumberInput,
  PasswordInput,
  SegmentedControl,
  Skeleton,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { IconBell } from "@tabler/icons-react";
import type { NotificationSettings } from "../../api/client";
import {
  useNotifications,
  useSaveNotifications,
  useStopNotifications,
  useTestNotification,
} from "../../api/notifications";
import { useAuthStatus } from "../../api/auth";
import { usePushDevices, useRemovePushDevice, useThisDevice, useTurnOnHere } from "../../api/push";
import { formatDayLabel } from "../../lib/dates";
import { onAppleMobile, pushSupported } from "../../lib/push";
import { CardTitle } from "./CardTitle";

/** The phones and computers where the app's own notifications are on, and turning them on here. */
function AppDevices({ switching }: { switching: boolean }) {
  const devices = usePushDevices();
  const here = useThisDevice();
  const turnOn = useTurnOnHere();
  const remove = useRemovePushDevice();
  const supported = pushSupported();
  const error = turnOn.error ?? remove.error ?? devices.error;
  const isHere = (endpoint: string) => here.data === endpoint;
  const onHere = devices.data?.some((d) => isHere(d.endpoint));

  return (
    <Stack gap="xs">
      <Text size="sm" c="dimmed">
        They show like any app's on each phone or computer where you turn them on, each encrypted
        so only that device can read it.
        {switching && " Save to send them this way instead."}
      </Text>
      {devices.data?.map((device) => (
        <Group key={device.id} justify="space-between" wrap="nowrap" gap="xs">
          <Text size="sm">
            {device.label}
            <Text span size="xs" c="dimmed">
              {` · since ${formatDayLabel(device.created_at.slice(0, 10))}`}
            </Text>
            {isHere(device.endpoint) && (
              <Badge variant="light" ml="xs">
                This device
              </Badge>
            )}
          </Text>
          <Button
            size="compact-xs"
            variant="subtle"
            color="red"
            loading={remove.isPending && remove.variables?.id === device.id}
            onClick={() => remove.mutate(device)}
          >
            {isHere(device.endpoint) ? "Turn off" : "Remove"}
          </Button>
        </Group>
      ))}
      {devices.data?.length === 0 && (
        <Text size="sm">No device has them turned on yet.</Text>
      )}
      {!supported ? (
        <Alert color="blue">
          {onAppleMobile()
            ? "On an iPhone or iPad, add openVitae to your Home Screen first (Share, then Add to Home Screen), then turn them on in the app from there."
            : "This browser can't show notifications from the app: turn them on from another, or use ntfy."}
        </Alert>
      ) : (
        !onHere && (
          <Group>
            <Button
              variant="default"
              leftSection={<IconBell size={16} />}
              loading={turnOn.isPending}
              // Asked for straight from the tap: Safari allows it only then.
              onClick={() => turnOn.mutate(Notification.requestPermission())}
            >
              Turn on for this device
            </Button>
          </Group>
        )
      )}
      {error && <Alert color="red">{error.message}</Alert>}
    </Stack>
  );
}

function NotificationsForm({ current }: { current: NotificationSettings }) {
  const localNetwork = useAuthStatus().data?.user?.local_network ?? true;
  const save = useSaveNotifications();
  const stop = useStopNotifications();
  const test = useTestNotification();
  const form = useForm({
    mode: "controlled",
    initialValues: {
      channel: current.channel,
      url: current.url ?? "",
      token: "",
      apprise_url: "",
      weekly_summary: current.weekly_summary,
      gear_alerts: current.gear_alerts,
      weigh_in: current.weigh_in_days != null,
      weigh_in_days: current.weigh_in_days ?? 7,
      load_alerts: current.load_alerts,
    },
    validate: {
      url: (value, all) =>
        all.channel !== "ntfy" || /^https?:\/\/\S{4,}$/.test(value.trim())
          ? null
          : "The full address, e.g. https://ntfy.sh/your-topic",
      apprise_url: (value, all) =>
        all.channel !== "apprise" || value.trim() || current.apprise_services.length
          ? null
          : "The address Apprise uses for the service",
      weigh_in_days: (value, all) =>
        !all.weigh_in || (Number.isInteger(value) && value >= 1 && value <= 60) ? null : "1 to 60 days",
    },
  });
  const error = save.error ?? stop.error ?? test.error;

  return (
    <form
      onSubmit={form.onSubmit((values) =>
        save.mutate(
          {
            channel: values.channel,
            url: values.channel === "ntfy" ? values.url.trim() : null,
            // Blank keeps the saved token or address; there's a separate way to remove a token.
            token: values.token.trim() ? values.token.trim() : null,
            apprise_url: values.apprise_url.trim() ? values.apprise_url.trim() : null,
            weekly_summary: values.weekly_summary,
            gear_alerts: values.gear_alerts,
            weigh_in_days: values.weigh_in ? values.weigh_in_days : null,
            load_alerts: values.load_alerts,
          },
          {
            onSuccess: () => {
              form.setFieldValue("token", "");
              form.setFieldValue("apprise_url", "");
              notifications.show({ message: "Notifications saved" });
            },
          },
        ),
      )}
    >
      <Stack gap="sm">
        {error && <Alert color="red">{error.message}</Alert>}
        <Input.Wrapper label="Send through">
          <SegmentedControl
            fullWidth
            data={[
              { value: "app", label: "This app" },
              { value: "ntfy", label: "ntfy" },
              { value: "apprise", label: "Another service", disabled: !localNetwork },
            ]}
            {...form.getInputProps("channel")}
          />
        </Input.Wrapper>
        {!localNetwork && (
          <Text size="xs" c="dimmed">
            Other services (through Apprise) are for accounts the owner lets use home network addresses.
          </Text>
        )}
        {form.values.channel === "app" ? (
          <AppDevices switching={current.enabled && current.channel !== "app"} />
        ) : form.values.channel === "ntfy" ? (
          <>
            <TextInput
              label="ntfy topic"
              placeholder="https://ntfy.sh/your-hard-to-guess-topic"
              {...form.getInputProps("url")}
            />
            <PasswordInput
              label="Access token"
              description={
                current.has_token
                  ? "Saved (encrypted). Type a new one to replace it."
                  : "Only for a protected topic on your own server"
              }
              autoComplete="off"
              {...form.getInputProps("token")}
            />
          </>
        ) : (
          <PasswordInput
            label="Apprise address"
            description={
              current.channel === "apprise" && current.apprise_services.length ? (
                `Saved (encrypted): sends to ${current.apprise_services.join(", ")}. Type a new one to replace it.`
              ) : (
                <>
                  Telegram, Pushover, Signal, email and many more, e.g. tgram://bot-token/chat-id;
                  see{" "}
                  <Anchor href="https://github.com/caronc/apprise/wiki" target="_blank" rel="noreferrer" inherit>
                    Apprise's list
                  </Anchor>
                  . Several can go in, separated by spaces.
                </>
              )
            }
            autoComplete="off"
            {...form.getInputProps("apprise_url")}
          />
        )}
        <Switch
          label="Weekly summary"
          description="Monday morning (or Sunday, if your weeks start then): last week against the four before"
          {...form.getInputProps("weekly_summary", { type: "checkbox" })}
        />
        <Switch
          label="Shoes due for retirement"
          description="When gear passes the distance you planned to retire it at"
          {...form.getInputProps("gear_alerts", { type: "checkbox" })}
        />
        <Switch
          label="Weigh-in reminder"
          description="When you haven't weighed in for a while; once each time"
          {...form.getInputProps("weigh_in", { type: "checkbox" })}
        />
        {form.values.weigh_in && (
          // Lined up with the switch's label: its track (38px) and the label's padding (12px).
          <NumberInput
            label="After how many days"
            min={1}
            max={60}
            allowDecimal={false}
            w={160}
            ml={50}
            {...form.getInputProps("weigh_in_days")}
          />
        )}
        <Switch
          label="Training load jumps"
          description="When your load over the last week passes 1.5 times your usual; again only after it settles"
          {...form.getInputProps("load_alerts", { type: "checkbox" })}
        />
        <Group>
          <Button type="submit" loading={save.isPending}>
            Save notifications
          </Button>
          {current.enabled && (
            <Button
              variant="default"
              loading={test.isPending}
              onClick={() =>
                test.mutate(undefined, {
                  onSuccess: () => notifications.show({ message: "Test sent" }),
                })
              }
            >
              Send a test
            </Button>
          )}
          {current.enabled && (
            <Button variant="subtle" color="red" loading={stop.isPending} onClick={() => stop.mutate()}>
              Stop
            </Button>
          )}
        </Group>
      </Stack>
    </form>
  );
}

/** Weekly summaries, gear alerts, weigh-in reminders and load alerts: from the app itself, or
 * through ntfy or Apprise. */
export function NotificationsCard() {
  const current = useNotifications();
  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle>Notifications</CardTitle>
        <Text size="sm" c="dimmed">
          A summary of your week and the alerts you choose: from this app, on your phones and
          computers; through ntfy (an app for iPhone and Android that works without Google
          services too); or, through Apprise, a service such as Telegram, Signal or email. With
          ntfy, use your own server or a hard-to-guess topic on ntfy.sh: anyone who knows a
          public topic can read it.
        </Text>
        {current.data ? (
          <NotificationsForm key={String(current.data.enabled)} current={current.data} />
        ) : (
          <Skeleton h={120} />
        )}
      </Stack>
    </Card>
  );
}
