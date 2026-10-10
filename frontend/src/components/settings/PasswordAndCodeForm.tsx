import { Alert, Button, PasswordInput, Stack, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import type { PasswordAndCodeBody } from "../../api/client";

/** Asks for the password and a current code before a sensitive change to two-factor sign-in. */
export function PasswordAndCodeForm({
  submitLabel,
  color,
  pending,
  error,
  onSubmit,
}: {
  submitLabel: string;
  color?: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (values: PasswordAndCodeBody) => void;
}) {
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { password: "", code: "" },
    validate: {
      password: (value) => (value ? null : "Enter your password"),
      code: (value) => (value.trim().length >= 6 ? null : "Enter a code"),
    },
  });

  return (
    <form onSubmit={form.onSubmit(onSubmit)}>
      <Stack>
        {error && <Alert color="red">{error.message}</Alert>}
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          key={form.key("password")}
          {...form.getInputProps("password")}
        />
        <TextInput
          label="Code"
          description="From your authenticator app, or one of your recovery codes"
          autoComplete="one-time-code"
          autoCapitalize="none"
          key={form.key("code")}
          {...form.getInputProps("code")}
        />
        <Button type="submit" color={color} loading={pending}>
          {submitLabel}
        </Button>
      </Stack>
    </form>
  );
}
