import { Alert, Button, PasswordInput, Stack, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useSetup } from "../api/auth";
import { AuthCard } from "../components/AuthCard";

const MIN_PASSWORD_LENGTH = 12;

/** First-run screen: creates the owner account. */
export function SetupPage() {
  const setup = useSetup();
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { display_name: "", username: "", password: "", confirm: "" },
    validate: {
      display_name: (value) => (value.trim() ? null : "Enter your name"),
      username: (value) =>
        /^[A-Za-z0-9_.-]{3,64}$/.test(value)
          ? null
          : "3–64 characters: letters, numbers, dots, dashes or underscores",
      password: (value) =>
        value.length >= MIN_PASSWORD_LENGTH ? null : `At least ${MIN_PASSWORD_LENGTH} characters`,
      confirm: (value, values) => (value === values.password ? null : "Passwords don't match"),
    },
  });

  return (
    <AuthCard subtitle="Welcome! Create the account that owns this server.">
      <form
        onSubmit={form.onSubmit(({ display_name, username, password }) =>
          setup.mutate({
            display_name,
            username,
            password,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
        )}
      >
        <Stack>
          {setup.isError && <Alert color="red">{setup.error.message}</Alert>}
          <TextInput
            label="Your name"
            autoComplete="name"
            key={form.key("display_name")}
            {...form.getInputProps("display_name")}
          />
          <TextInput
            label="Username"
            autoComplete="username"
            autoCapitalize="none"
            key={form.key("username")}
            {...form.getInputProps("username")}
          />
          <PasswordInput
            label="Password"
            description={`At least ${MIN_PASSWORD_LENGTH} characters. A passphrase works well.`}
            autoComplete="new-password"
            key={form.key("password")}
            {...form.getInputProps("password")}
          />
          <PasswordInput
            label="Repeat password"
            autoComplete="new-password"
            key={form.key("confirm")}
            {...form.getInputProps("confirm")}
          />
          <Button type="submit" loading={setup.isPending} fullWidth mt="xs">
            Create account
          </Button>
        </Stack>
      </form>
    </AuthCard>
  );
}
