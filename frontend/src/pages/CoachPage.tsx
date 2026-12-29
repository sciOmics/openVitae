import {
  ActionIcon,
  Alert,
  Anchor,
  Box,
  Button,
  Card,
  Center,
  Code,
  Container,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { IconEye, IconNotes, IconSend } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { CoachMessage, CoachPending } from "../api/client";
import { useAskCoach, useChooseCoach, useClearCoach, useCoachMessages, useCoachSettings } from "../api/coach";
import { NoteLogModal } from "../components/coach/NoteLogModal";
import { lookedAt, toolLabel } from "../lib/coach";

function Question({ text }: { text: string }) {
  return (
    <Paper
      radius="md"
      px="sm"
      py={6}
      bg="var(--mantine-primary-color-light)"
      style={{ alignSelf: "flex-end", maxWidth: "85%" }}
    >
      <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
        {text}
      </Text>
    </Paper>
  );
}

/** The coach's answer, what it looked up, and on request exactly what that sent the model. */
function Answer({ message }: { message: CoachMessage }) {
  const [shown, setShown] = useState(false);
  const looked = lookedAt(message.tools.map((t) => t.name));
  return (
    <Box style={{ maxWidth: "92%" }}>
      <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
        {message.text}
      </Text>
      {looked && (
        <Group gap={6} mt={4}>
          <Text size="xs" c="dimmed">
            {looked}
          </Text>
          <Anchor component="button" type="button" size="xs" onClick={() => setShown((s) => !s)}>
            {shown ? "Hide what was sent" : "Show what was sent"}
          </Anchor>
        </Group>
      )}
      {shown && (
        <Stack gap={6} mt={6}>
          {message.tools.map((tool, i) => (
            <div key={i}>
              <Text size="xs" fw={500}>
                {toolLabel(tool.name).replace(/^./, (c) => c.toUpperCase())}
                {Object.keys(tool.arguments).length > 0 && (
                  <Text span size="xs" c="dimmed">
                    {" "}
                    {JSON.stringify(tool.arguments)}
                  </Text>
                )}
              </Text>
              <Code block mah={200} style={{ overflow: "auto", whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
                {tool.result}
              </Code>
            </div>
          ))}
        </Stack>
      )}
    </Box>
  );
}

/** The coach wants to look at a kind of data it asks about first: this once, always, or not. */
function Approval({
  pending,
  busy,
  onChoose,
}: {
  pending: CoachPending;
  busy: boolean;
  onChoose: (choice: "once" | "always" | "deny") => void;
}) {
  const what = pending.label.toLowerCase();
  return (
    <Card withBorder padding="sm" role="group" aria-label={`May the coach look at your ${what}?`}>
      <Stack gap="xs">
        <Group gap={8} wrap="nowrap" align="flex-start">
          <IconEye size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
          <div>
            <Text size="sm" fw={500}>
              To answer, the coach wants to look at your {what}
            </Text>
            <Text size="xs" c="dimmed">
              {toolLabel(pending.tool).replace(/^./, (c) => c.toUpperCase())}
              {Object.keys(pending.arguments).length > 0 && ` ${JSON.stringify(pending.arguments)}`}. What
              it finds goes to the model.
            </Text>
          </div>
        </Group>
        <Group gap="xs">
          <Button size="xs" onClick={() => onChoose("once")} disabled={busy}>
            Allow once
          </Button>
          <Button size="xs" variant="light" onClick={() => onChoose("always")} disabled={busy}>
            Always allow
          </Button>
          <Button size="xs" variant="default" onClick={() => onChoose("deny")} disabled={busy}>
            Don't allow
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}

/** A conversation with the coach, which looks things up in the log before it answers. */
export function CoachPage() {
  const settings = useCoachSettings();
  const messages = useCoachMessages();
  const ask = useAskCoach();
  const choose = useChooseCoach();
  const clear = useClearCoach();
  // A question waiting for the person to say whether the coach may look at something.
  const [pending, setPending] = useState<CoachPending | null>(null);
  const busy = ask.isPending || choose.isPending;
  const [text, setText] = useState("");
  const [noting, setNoting] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const count = messages.data?.length ?? 0;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count, busy, pending]);

  function send() {
    const question = text.trim();
    if (!question || busy) return;
    setPending(null);
    choose.reset();
    ask.mutate(question, {
      onSuccess: (result) => {
        setText("");
        setPending(result.pending ?? null);
      },
    });
  }

  function decide(choice: "once" | "always" | "deny") {
    if (!pending) return;
    choose.mutate(
      { id: pending.id, choice },
      {
        onSuccess: (result) => setPending(result.pending ?? null),
        onError: () => setPending(null),
      },
    );
  }

  if (settings.isPending || messages.isPending) {
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }
  if (!settings.data?.configured) {
    return (
      <Container size="sm" p={0}>
        <Stack>
          <Title order={2}>Coach</Title>
          <Card withBorder>
            <Stack gap="sm" align="flex-start">
              <Text size="sm">
                The coach answers questions about your training and health by looking things up
                in your log. It needs a language model: one on your network, an OpenAI-compatible
                service, or Anthropic's Claude.
              </Text>
              <Button component={Link} to="/settings/coach" variant="light">
                Set it up in Settings
              </Button>
            </Stack>
          </Card>
        </Stack>
      </Container>
    );
  }

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Coach</Title>
          <Group gap="xs">
            <Button variant="light" size="compact-sm" leftSection={<IconNotes size={14} />} onClick={() => setNoting(true)}>
              Log a note
            </Button>
            {count > 0 && (
              <Button variant="subtle" color="gray" size="compact-sm" loading={clear.isPending} onClick={() => clear.mutate()}>
                Clear
              </Button>
            )}
          </Group>
        </Group>
        {count === 0 && !busy && !pending && (
          <Text size="sm" c="dimmed">
            Ask about your training, recovery, symptoms or plans: "How did this week compare
            with last month?", "Is my running load going up too fast?", "What changed before my
            knee started hurting?"
          </Text>
        )}
        <Stack gap="md">
          {messages.data?.map((message) =>
            message.role === "user" ? (
              <Question key={message.id} text={message.text} />
            ) : (
              <Answer key={message.id} message={message} />
            ),
          )}
          {pending && (
            <>
              <Question text={pending.question} />
              {!choose.isPending && <Approval pending={pending} busy={busy} onChoose={decide} />}
            </>
          )}
          {busy && (
            <>
              {ask.isPending && <Question text={ask.variables} />}
              <Group gap="xs">
                <Loader size="xs" />
                <Text size="sm" c="dimmed">
                  Looking things up…
                </Text>
              </Group>
            </>
          )}
          <div ref={end} />
        </Stack>
        {(ask.error ?? choose.error) && <Alert color="red">{(ask.error ?? choose.error)!.message}</Alert>}
        <Group align="flex-end" gap="xs" wrap="nowrap">
          <Textarea
            aria-label="Your question"
            placeholder="Ask the coach"
            autosize
            minRows={1}
            maxRows={5}
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            onKeyDown={(event) => {
              // Enter sends on a keyboard; Shift+Enter starts a new line.
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
            style={{ flex: 1 }}
          />
          <ActionIcon size="lg" aria-label="Send" onClick={send} loading={busy} disabled={!text.trim()}>
            <IconSend size={18} />
          </ActionIcon>
        </Group>
        <Text size="xs" c="dimmed">
          The coach reads your log but can't change it. It can be wrong, and it isn't a doctor:
          for pain or anything worrying, see a professional.
        </Text>
      </Stack>
      <NoteLogModal opened={noting} onClose={() => setNoting(false)} />
    </Container>
  );
}
