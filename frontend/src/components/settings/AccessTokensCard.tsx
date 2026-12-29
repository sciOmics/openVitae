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
  Input,
  Modal,
  PasswordInput,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { IconCheck, IconCopy, IconKey, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { AccessToken, DataKind, NewAccessToken } from "../../api/client";
import {
  useAccessTokens,
  useCreateAccessToken,
  useDataKinds,
  useRevokeAccessToken,
} from "../../api/tokens";
import { formatDayLabel } from "../../lib/dates";

const EXPIRY = [
  { value: "30", label: "In 30 days" },
  { value: "90", label: "In 90 days" },
  { value: "365", label: "In a year" },
  { value: "never", label: "Never" },
];

const day = (iso: string) => formatDayLabel(iso.slice(0, 10));

type Scope = AccessToken["scope"];

const SCOPES: { value: Scope; label: string; description: string }[] = [
  { value: "read", label: "Read only", description: "Fetches your data but can't change it" },
  { value: "write", label: "Read and write", description: "Can also log and change things" },
  {
    value: "assistant",
    label: "Assistant",
    description: "For an assistant such as Claude Code, over MCP: it reads only what you tick, and nothing else",
  },
];

const BADGES: Record<Scope, { label: string; color: string }> = {
  read: { label: "Read only", color: "gray" },
  write: { label: "Read and write", color: "orange" },
  assistant: { label: "Assistant", color: "blue" },
};

/** "Training, Body and recovery", for an assistant token's kinds of data. */
function kindsLabel(keys: string[], kinds: DataKind[] | undefined): string {
  const labels = keys.map((key) => kinds?.find((kind) => kind.key === key)?.label ?? key);
  return labels.length ? labels.join(", ") : "Nothing";
}

function TokenRow({ token }: { token: AccessToken }) {
  const revoke = useRevokeAccessToken();
  const kinds = useDataKinds();
  const [confirm, setConfirm] = useState(false);
  const badge = BADGES[token.scope];
  return (
    <Stack gap={2} py={6}>
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm" fw={500} truncate>
          {token.name}{" "}
          <Text span c="dimmed" ff="monospace" size="xs">
            {token.prefix}…
          </Text>
        </Text>
        <Badge variant="light" color={badge.color} style={{ flexShrink: 0 }}>
          {badge.label}
        </Badge>
      </Group>
      {token.shared && (
        <Text size="xs" c="dimmed">
          May look at: {kindsLabel(token.shared, kinds.data)}
        </Text>
      )}
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="xs" c="dimmed">
          {token.last_used_at ? `Last used ${day(token.last_used_at)}` : "Never used"}
          {` · ${token.expires_at ? `expires ${day(token.expires_at)}` : "doesn't expire"}`}
        </Text>
        {confirm ? (
          <Group gap={4} wrap="nowrap">
            <Button size="compact-xs" color="red" loading={revoke.isPending} onClick={() => revoke.mutate(token.id)}>
              Revoke
            </Button>
            <Button size="compact-xs" variant="default" onClick={() => setConfirm(false)}>
              Keep
            </Button>
          </Group>
        ) : (
          <Button size="compact-xs" variant="subtle" color="red" onClick={() => setConfirm(true)}>
            Revoke
          </Button>
        )}
      </Group>
    </Stack>
  );
}

function NewTokenForm({ onMade }: { onMade: (token: NewAccessToken) => void }) {
  const create = useCreateAccessToken();
  const kinds = useDataKinds();
  const atFirst = (kinds.data ?? []).filter((kind) => kind.shared_at_first).map((kind) => kind.key);
  const form = useForm({
    mode: "controlled",
    initialValues: { name: "", scope: "read" as Scope, shared: null as string[] | null, expiry: "90", password: "" },
    validate: {
      name: (value: string) => (value.trim() ? null : "Say what it's for"),
      password: (value: string) => (value ? null : "Enter your password"),
    },
  });
  return (
    <form
      onSubmit={form.onSubmit((values) =>
        create.mutate(
          {
            name: values.name.trim(),
            scope: values.scope,
            shared: values.scope === "assistant" ? ((values.shared ?? atFirst) as DataKind["key"][]) : null,
            expires_in_days: values.expiry === "never" ? null : Number(values.expiry),
            password: values.password,
          },
          { onSuccess: onMade },
        ),
      )}
    >
      <Stack>
        {create.error && <Alert color="red">{create.error.message}</Alert>}
        <TextInput label="What it's for" placeholder="e.g. Weigh-in shortcut" data-autofocus {...form.getInputProps("name")} />
        <Input.Wrapper
          label="It can"
          description={SCOPES.find((scope) => scope.value === form.values.scope)?.description}
        >
          <SegmentedControl
            fullWidth
            data={SCOPES.map(({ value, label }) => ({ value, label }))}
            {...form.getInputProps("scope")}
          />
        </Input.Wrapper>
        {form.values.scope === "assistant" && (
          <Checkbox.Group
            label="What it may look at"
            value={form.values.shared ?? atFirst}
            onChange={(value) => form.setFieldValue("shared", value)}
          >
            <Stack gap="xs" mt={4}>
              {kinds.data?.map((kind) => (
                <Checkbox key={kind.key} value={kind.key} label={kind.label} description={kind.description} />
              ))}
            </Stack>
          </Checkbox.Group>
        )}
        <Select label="Expires" data={EXPIRY} allowDeselect={false} {...form.getInputProps("expiry")} />
        <PasswordInput label="Your password" description="To confirm it's you" {...form.getInputProps("password")} />
        <Button type="submit" loading={create.isPending}>
          Make token
        </Button>
      </Stack>
    </form>
  );
}

function ShowOnce({ token, onDone }: { token: NewAccessToken; onDone: () => void }) {
  const origin = window.location.origin;
  const example =
    token.scope === "assistant"
      ? `claude mcp add --transport http openvitae ${origin}/mcp --header "Authorization: Bearer ${token.token}"`
      : `curl -H "Authorization: Bearer ${token.token}" ${origin}/api/v1/activities`;
  return (
    <Stack>
      <Alert color="yellow" title="Copy it now">
        This is the only time the token is shown. Keep it somewhere safe: anyone with it can{" "}
        {token.scope === "write" ? "read and change your data" : token.scope === "assistant" ? "read what you ticked" : "read your data"}.
      </Alert>
      <Group wrap="nowrap" gap="xs">
        <Code block style={{ flex: 1, wordBreak: "break-all", whiteSpace: "pre-wrap" }}>
          {token.token}
        </Code>
        <CopyButton value={token.token}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? "Copied" : "Copy"}>
              <ActionIcon variant="light" size="lg" onClick={copy} aria-label="Copy the token">
                {copied ? <IconCheck size={18} /> : <IconCopy size={18} />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      </Group>
      <Text size="sm">
        {token.scope === "assistant"
          ? "Add it to your assistant as an MCP server, for example in Claude Code:"
          : "Send it in an Authorization header, for example:"}
      </Text>
      <Code block style={{ wordBreak: "break-all", whiteSpace: "pre-wrap" }}>
        {example}
      </Code>
      <Button onClick={onDone}>Done</Button>
    </Stack>
  );
}

/** Personal access tokens: keys for scripts and phone shortcuts, made and revoked here. */
export function AccessTokensCard() {
  const tokens = useAccessTokens();
  const [opened, setOpened] = useState(false);
  const [made, setMade] = useState<NewAccessToken | null>(null);
  const list = tokens.data ?? [];
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between">
          <Text fw={500}>Access tokens</Text>
          <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setOpened(true)}>
            New token
          </Button>
        </Group>
        <Text size="sm" c="dimmed">
          For scripts and phone shortcuts that log a weigh-in or fetch your data. Tokens skip the
          two-factor step, so make them read only unless they need to change things.
        </Text>
        <Text size="sm" c="dimmed">
          Assistants that speak MCP, such as Claude, can look through your data at{" "}
          <Code>{`${window.location.origin}/mcp`}</Code> with a read-only token.
        </Text>
        {list.length === 0 ? (
          <Group gap="xs" c="dimmed">
            <IconKey size={16} />
            <Text size="sm">No tokens.</Text>
          </Group>
        ) : (
          list.map((token, index) => (
            <div key={token.id}>
              {index > 0 && <Divider />}
              <TokenRow token={token} />
            </div>
          ))
        )}
      </Stack>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        onExitTransitionEnd={() => setMade(null)}
        title={made ? "Your new token" : "New access token"}
        closeOnClickOutside={!made}
      >
        {made ? <ShowOnce token={made} onDone={() => setOpened(false)} /> : <NewTokenForm onMade={setMade} />}
      </Modal>
    </Card>
  );
}
