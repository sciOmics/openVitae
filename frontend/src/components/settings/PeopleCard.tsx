import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Code,
  CopyButton,
  Divider,
  Group,
  Menu,
  Modal,
  PasswordInput,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { IconCheck, IconCopy, IconDots, IconUserPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { AccountLink, NewAccountLink, Person } from "../../api/client";
import {
  useAccountLinks,
  useCancelLink,
  useDeletePerson,
  useInvite,
  usePeople,
  useResetLink,
  useUpdatePerson,
} from "../../api/people";
import { formatDayLabel } from "../../lib/dates";
import { linkUrl } from "../../lib/accountLinks";
import { CardTitle } from "./CardTitle";

const day = (iso: string) => formatDayLabel(iso.slice(0, 10));

const LASTS = [
  { value: "1", label: "1 day" },
  { value: "3", label: "3 days" },
  { value: "7", label: "A week" },
  { value: "30", label: "30 days" },
];

/** A link from the owner, shown the one time it can be. */
function ShowLink({ link, onDone }: { link: NewAccountLink; onDone: () => void }) {
  const url = linkUrl(link);
  return (
    <Stack>
      <Text size="sm">
        {link.kind === "invite"
          ? "Send this link to them however you like."
          : `Send this link to ${link.username}.`}{" "}
        It works once, until {day(link.expires_at)}, and this is the only time it's shown.
      </Text>
      <Group wrap="nowrap" gap="xs">
        <Code block style={{ flex: 1, wordBreak: "break-all", whiteSpace: "pre-wrap" }}>
          {url}
        </Code>
        <CopyButton value={url}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? "Copied" : "Copy"}>
              <ActionIcon variant="light" size="lg" onClick={copy} aria-label="Copy the link">
                {copied ? <IconCheck size={18} /> : <IconCopy size={18} />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      </Group>
      <Button onClick={onDone}>Done</Button>
    </Stack>
  );
}

function InviteForm({ onMade }: { onMade: (link: NewAccountLink) => void }) {
  const invite = useInvite();
  const form = useForm({ mode: "controlled", initialValues: { name: "", days: "7" } });
  return (
    <form
      onSubmit={form.onSubmit((values) =>
        invite.mutate({ name: values.name.trim() || null, days: Number(values.days) }, { onSuccess: onMade }),
      )}
    >
      <Stack>
        {invite.error && <Alert color="red">{invite.error.message}</Alert>}
        <Text size="sm" c="dimmed">
          They choose their own username and password. Their data is theirs: you'll see their name here,
          not what they log.
        </Text>
        <TextInput
          label="Who it's for"
          description="Optional, to remind you"
          data-autofocus
          {...form.getInputProps("name")}
        />
        <Select label="The link works for" data={LASTS} allowDeselect={false} {...form.getInputProps("days")} />
        <Button type="submit" loading={invite.isPending}>
          Make invite link
        </Button>
      </Stack>
    </form>
  );
}

function ResetForm({ person, onMade }: { person: Person; onMade: (link: NewAccountLink) => void }) {
  const reset = useResetLink();
  const [clearTwoFactor, setClearTwoFactor] = useState(false);
  return (
    <Stack>
      {reset.error && <Alert color="red">{reset.error.message}</Alert>}
      <Text size="sm">
        A link for {person.display_name} to choose a new password. Their current one keeps working until
        the link is used; then they're signed out everywhere and their access tokens stop working.
      </Text>
      {person.two_factor_enabled && (
        <Checkbox
          label="Turn off two-step sign-in too"
          description="If they've lost their authenticator and their recovery codes"
          checked={clearTwoFactor}
          onChange={(event) => setClearTwoFactor(event.currentTarget.checked)}
        />
      )}
      <Button loading={reset.isPending} onClick={() => reset.mutate({ id: person.id, clearTwoFactor }, { onSuccess: onMade })}>
        Make reset link
      </Button>
    </Stack>
  );
}

function DeleteForm({ person, onDone }: { person: Person; onDone: () => void }) {
  const remove = useDeletePerson();
  const [password, setPassword] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        remove.mutate({ id: person.id, password }, { onSuccess: onDone });
      }}
    >
      <Stack>
        {remove.error && <Alert color="red">{remove.error.message}</Alert>}
        <Text size="sm">
          This deletes {person.display_name}'s account and everything in it: activities, recordings,
          photos, all of it. It can't be undone. Backups made before keep a copy until they're replaced.
        </Text>
        <Text size="sm">To keep their data, turn the account off instead, or ask them to export it first.</Text>
        <PasswordInput
          label="Your password"
          description="To confirm it's you"
          value={password}
          onChange={(event) => setPassword(event.currentTarget.value)}
        />
        <Button type="submit" color="red" disabled={!password} loading={remove.isPending}>
          Delete {person.display_name}'s account
        </Button>
      </Stack>
    </form>
  );
}

type Dialog = { kind: "invite" } | { kind: "reset"; person: Person } | { kind: "delete"; person: Person };

function PersonRow({ person, onDialog }: { person: Person; onDialog: (dialog: Dialog) => void }) {
  const update = useUpdatePerson();
  return (
    <Stack gap={2} py={6} role="group" aria-label={person.display_name}>
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={500} truncate>
            {person.display_name}{" "}
            <Text span size="xs" c="dimmed">
              {person.username}
            </Text>
          </Text>
          <Text size="xs" c="dimmed">
            {person.last_seen_at ? `Last seen ${day(person.last_seen_at)}` : "Not signed in"} · joined{" "}
            {day(person.created_at)}
          </Text>
        </div>
        {!person.is_owner && (
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label={`Change ${person.display_name}'s account`}>
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item onClick={() => onDialog({ kind: "reset", person })}>Password reset link</Menu.Item>
              <Menu.Item onClick={() => update.mutate({ id: person.id, local_network: !person.local_network })}>
                {person.local_network ? "Stop allowing home network addresses" : "Allow home network addresses"}
              </Menu.Item>
              <Menu.Item onClick={() => update.mutate({ id: person.id, disabled: !person.disabled })}>
                {person.disabled ? "Turn account on" : "Turn account off"}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item color="red" onClick={() => onDialog({ kind: "delete", person })}>
                Delete account…
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      </Group>
      <Group gap={4}>
        {person.is_owner && <Badge variant="light">Owner</Badge>}
        {person.disabled && (
          <Badge variant="light" color="red">
            Turned off
          </Badge>
        )}
        {person.two_factor_enabled && (
          <Badge variant="light" color="gray">
            Two-step sign-in
          </Badge>
        )}
        {!person.is_owner && person.local_network && (
          <Badge variant="light" color="orange">
            Home network
          </Badge>
        )}
      </Group>
      {update.error && (
        <Text size="xs" c="red">
          {update.error.message}
        </Text>
      )}
    </Stack>
  );
}

function LinkRow({ link }: { link: AccountLink }) {
  const cancel = useCancelLink();
  const what =
    link.kind === "invite" ? `Invite${link.name ? ` for ${link.name}` : ""}` : `Password reset for ${link.username}`;
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs" py={4} role="group" aria-label={what}>
      <div style={{ minWidth: 0 }}>
        <Text size="sm" truncate>
          {what}
        </Text>
        <Text size="xs" c="dimmed">
          Works until {day(link.expires_at)}
        </Text>
      </div>
      <Button size="compact-xs" variant="subtle" color="red" loading={cancel.isPending} onClick={() => cancel.mutate(link.id)}>
        Withdraw
      </Button>
    </Group>
  );
}

/** For the owner: who else uses this server, invites for more, and help when someone's locked out. */
export function PeopleCard() {
  const people = usePeople();
  const links = useAccountLinks();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [opened, setOpened] = useState(false);
  const [made, setMade] = useState<NewAccountLink | null>(null);
  const open = (next: Dialog) => {
    setDialog(next);
    setOpened(true);
  };
  const close = () => setOpened(false);
  const title = made
    ? made.kind === "invite"
      ? "Invite link"
      : "Password reset link"
    : dialog?.kind === "invite"
      ? "Invite someone"
      : dialog?.kind === "reset"
        ? "Password reset"
        : "Delete account";
  const pending = links.data ?? [];
  return (
    <Stack>
      <Card withBorder>
        <Stack gap="sm">
          <Group justify="space-between">
            <CardTitle>People</CardTitle>
            <Button ml="auto" size="xs" variant="light" leftSection={<IconUserPlus size={14} />} onClick={() => open({ kind: "invite" })}>
              Invite someone
            </Button>
          </Group>
          <Text size="sm" c="dimmed">
            Everyone on this server has their own data, settings and sign-in. You see who they are, not what
            they log.
          </Text>
          {people.error && <Alert color="red">{people.error.message}</Alert>}
          {(people.data ?? []).map((person, index) => (
            <div key={person.id}>
              {index > 0 && <Divider />}
              <PersonRow person={person} onDialog={open} />
            </div>
          ))}
        </Stack>
      </Card>
      {pending.length > 0 && (
        <Card withBorder>
          <Stack gap={4}>
            <Text fw={500}>Links not used yet</Text>
            {pending.map((link) => (
              <LinkRow key={link.id} link={link} />
            ))}
          </Stack>
        </Card>
      )}
      <Text size="xs" c="dimmed">
        Home network addresses: anyone you allow may point the coach and notifications at servers on the
        network this one is on, such as a model running at home. Allow only people you trust with that.
      </Text>
      <Modal
        opened={opened}
        onClose={close}
        onExitTransitionEnd={() => {
          setMade(null);
          setDialog(null);
        }}
        title={title}
        closeOnClickOutside={!made}
      >
        {made ? (
          <ShowLink link={made} onDone={close} />
        ) : dialog?.kind === "invite" ? (
          <InviteForm onMade={setMade} />
        ) : dialog?.kind === "reset" ? (
          <ResetForm person={dialog.person} onMade={setMade} />
        ) : dialog?.kind === "delete" ? (
          <DeleteForm person={dialog.person} onDone={close} />
        ) : null}
      </Modal>
    </Stack>
  );
}
