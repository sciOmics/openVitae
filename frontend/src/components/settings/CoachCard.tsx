import {
  Alert,
  Button,
  Card,
  Checkbox,
  Group,
  Input,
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
import { useCoachSettings, useRemoveCoachSettings, useSaveCoachSettings, useTestCoach } from "../../api/coach";
import type { CoachSettings, CoachSettingsInput } from "../../api/client";

const MODEL_EXAMPLES = { openai: "e.g. llama3.1:8b", anthropic: "e.g. claude-opus-5-5" } as const;

function CoachForm({ current }: { current: CoachSettings }) {
  const save = useSaveCoachSettings();
  const remove = useRemoveCoachSettings();
  const test = useTestCoach();
  const form = useForm({
    mode: "controlled",
    initialValues: {
      provider: (current.provider ?? "openai") as CoachSettingsInput["provider"],
      base_url: current.base_url ?? "",
      model: current.model ?? "",
      api_key: "",
      shared: current.configured ? current.shared : ["profile", "training", "body", "plans"],
      weekly_review: current.weekly_review,
    },
    validate: {
      base_url: (value, all) =>
        all.provider !== "openai" || /^https?:\/\/\S{3,}$/.test(value.trim())
          ? null
          : "The full address, e.g. http://192.168.1.20:11434/v1",
      model: (value) => (value.trim() ? null : "The model's name, as the server knows it"),
    },
  });
  const error = save.error ?? remove.error;
  const provider = form.values.provider;

  return (
    <form
      onSubmit={form.onSubmit((values) =>
        save.mutate(
          {
            provider: values.provider,
            base_url: values.provider === "openai" ? values.base_url.trim() : null,
            model: values.model.trim(),
            // Blank keeps the saved key.
            api_key: values.api_key.trim() ? values.api_key.trim() : null,
            shared: values.shared as CoachSettingsInput["shared"],
            weekly_review: values.weekly_review,
          },
          {
            onSuccess: () => {
              form.setFieldValue("api_key", "");
              test.reset();
              notifications.show({ message: "Coach saved" });
            },
          },
        ),
      )}
    >
      <Stack gap="sm">
        {error && <Alert color="red">{error.message}</Alert>}
        <Input.Wrapper label="Model">
          <SegmentedControl
            fullWidth
            data={[
              { value: "openai", label: "OpenAI-compatible" },
              { value: "anthropic", label: "Anthropic" },
            ]}
            {...form.getInputProps("provider")}
          />
        </Input.Wrapper>
        {provider === "openai" && (
          <TextInput
            label="Address"
            description="Ollama, LM Studio, llama.cpp or vLLM on your network, or a hosted service"
            placeholder="http://192.168.1.20:11434/v1"
            {...form.getInputProps("base_url")}
          />
        )}
        <TextInput label="Model name" placeholder={MODEL_EXAMPLES[provider]} {...form.getInputProps("model")} />
        <PasswordInput
          label="API key"
          description={
            current.has_key && current.provider === provider
              ? "Saved (encrypted). Type a new one to replace it."
              : provider === "openai"
                ? "Hosted services need one; most servers on your network don't"
                : "From the Anthropic Console"
          }
          autoComplete="off"
          {...form.getInputProps("api_key")}
        />
        <Checkbox.Group
          label="What it may look at"
          description="Only what it looks up in these goes to the model"
          {...form.getInputProps("shared")}
        >
          <Stack gap={6} mt={6}>
            {current.categories.map((category) => (
              <Checkbox
                key={category.key}
                value={category.key}
                label={category.label}
                description={category.description}
              />
            ))}
          </Stack>
        </Checkbox.Group>
        <Switch
          label="Weekly review"
          description="On Monday morning (or Sunday, if your weeks start then), the coach reviews the week before. It joins the conversation, and your notifications if they're set up."
          {...form.getInputProps("weekly_review", { type: "checkbox" })}
        />
        {test.data && (
          <Alert color="teal" title="It answered">
            {test.data.reply}
          </Alert>
        )}
        {test.error && <Alert color="red">{test.error.message}</Alert>}
        <Group>
          <Button type="submit" loading={save.isPending}>
            Save coach
          </Button>
          {current.configured && (
            <Button variant="default" loading={test.isPending} onClick={() => test.mutate()}>
              Test
            </Button>
          )}
          {current.configured && (
            <Button variant="subtle" color="red" loading={remove.isPending} onClick={() => remove.mutate()}>
              Remove
            </Button>
          )}
        </Group>
      </Stack>
    </form>
  );
}

/** The coach's model, and what it may look at. */
export function CoachCard() {
  const current = useCoachSettings();
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Text fw={500}>Coach</Text>
        <Text size="sm" c="dimmed">
          A chat that looks things up in your log, with a language model you choose: one running
          on your network, any OpenAI-compatible service, or Anthropic's Claude. What it looks up
          goes to that model; with a hosted service, that means it leaves your server. It only
          reads, and "Test" sends nothing from your log.
        </Text>
        {current.data ? (
          <CoachForm key={String(current.data.configured)} current={current.data} />
        ) : (
          <Skeleton h={160} />
        )}
      </Stack>
    </Card>
  );
}
