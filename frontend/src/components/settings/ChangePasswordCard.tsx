import { Alert, Button, Card, Checkbox, PasswordInput, Stack, Text } from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { useChangePassword } from "../../api/auth";

const MIN_PASSWORD_LENGTH = 12;

export function ChangePasswordCard() {
  const change = useChangePassword();
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { current_password: "", new_password: "", confirm: "", revoke_tokens: true },
    validate: {
      current_password: (value) => (value ? null : "Enter your current password"),
      new_password: (value) =>
        value.length >= MIN_PASSWORD_LENGTH ? null : `At least ${MIN_PASSWORD_LENGTH} characters`,
      confirm: (value, values) => (value === values.new_password ? null : "Passwords don't match"),
    },
  });

  return (
    <Card withBorder>
      <form
        onSubmit={form.onSubmit(({ current_password, new_password, revoke_tokens }) =>
          change.mutate(
            { current_password, new_password, revoke_tokens },
            {
              onSuccess: () => {
                form.reset();
                notifications.show({
                  message: revoke_tokens
                    ? "Password changed. Your other devices are signed out, and access tokens revoked."
                    : "Password changed. Your other devices have been signed out.",
                });
              },
            },
          ),
        )}
      >
        <Stack gap="sm">
          <Text fw={500}>Password</Text>
          {change.isError && <Alert color="red">{change.error.message}</Alert>}
          <PasswordInput
            label="Current password"
            autoComplete="current-password"
            key={form.key("current_password")}
            {...form.getInputProps("current_password")}
          />
          <PasswordInput
            label="New password"
            description={`At least ${MIN_PASSWORD_LENGTH} characters`}
            autoComplete="new-password"
            key={form.key("new_password")}
            {...form.getInputProps("new_password")}
          />
          <PasswordInput
            label="Repeat new password"
            autoComplete="new-password"
            key={form.key("confirm")}
            {...form.getInputProps("confirm")}
          />
          <Checkbox
            label="Also revoke access tokens"
            description="Whoever had your password could have made one. Scripts and shortcuts then need new ones."
            key={form.key("revoke_tokens")}
            {...form.getInputProps("revoke_tokens", { type: "checkbox" })}
          />
          <Button type="submit" variant="default" loading={change.isPending}>
            Change password
          </Button>
        </Stack>
      </form>
    </Card>
  );
}
