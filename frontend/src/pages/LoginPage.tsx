import { Alert, Anchor, Button, PasswordInput, PinInput, Stack, Text, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import { useLogin, useLoginSecondFactor } from "../api/auth";
import { AuthCard } from "../components/AuthCard";

export function LoginPage() {
  const [needsCode, setNeedsCode] = useState(false);

  return needsCode ? (
    <CodeStep onRestart={() => setNeedsCode(false)} />
  ) : (
    <PasswordStep onNeedsCode={() => setNeedsCode(true)} />
  );
}

function PasswordStep({ onNeedsCode }: { onNeedsCode: () => void }) {
  const login = useLogin();
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { username: "", password: "" },
    validate: {
      username: (value) => (value.trim() ? null : "Enter your username"),
      password: (value) => (value ? null : "Enter your password"),
    },
  });

  return (
    <AuthCard subtitle="Sign in to continue.">
      <form
        onSubmit={form.onSubmit((values) =>
          login.mutate(values, {
            onSuccess: (result) => {
              if (result.two_factor_required) onNeedsCode();
            },
          }),
        )}
      >
        <Stack>
          {login.isError && <Alert color="red">{login.error.message}</Alert>}
          <TextInput
            label="Username"
            autoComplete="username"
            autoCapitalize="none"
            key={form.key("username")}
            {...form.getInputProps("username")}
          />
          <PasswordInput
            label="Password"
            autoComplete="current-password"
            key={form.key("password")}
            {...form.getInputProps("password")}
          />
          <Button type="submit" loading={login.isPending} fullWidth mt="xs">
            Sign in
          </Button>
          <Text size="xs" c="dimmed" ta="center">
            Forgot your password? Ask whoever runs this server for a reset link.
          </Text>
        </Stack>
      </form>
    </AuthCard>
  );
}

function CodeStep({ onRestart }: { onRestart: () => void }) {
  const verify = useLoginSecondFactor();
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  // Bumped after a wrong code to remount the code boxes empty, with the cursor in the first one.
  const [attempt, setAttempt] = useState(0);
  // The server forgets a half-finished sign-in after a few minutes or too many wrong codes.
  const expired = verify.isError && verify.error.message.includes("password again");

  return (
    <AuthCard subtitle="Enter the 6-digit code from your authenticator app.">
      <Stack>
        {verify.isError && <Alert color="red">{verify.error.message}</Alert>}
        {expired ? (
          <Button onClick={onRestart}>Start again</Button>
        ) : useRecoveryCode ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              verify.mutate(recoveryCode);
            }}
          >
            <Stack>
              <TextInput
                label="Recovery code"
                placeholder="xxxxx-xxxxx"
                autoComplete="off"
                autoCapitalize="none"
                autoFocus
                value={recoveryCode}
                onChange={(event) => setRecoveryCode(event.currentTarget.value)}
              />
              <Button type="submit" loading={verify.isPending} disabled={!recoveryCode.trim()}>
                Verify
              </Button>
            </Stack>
          </form>
        ) : (
          <Stack align="center">
            <PinInput
              key={attempt}
              length={6}
              type="number"
              inputMode="numeric"
              oneTimeCode
              autoFocus
              size="lg"
              disabled={verify.isPending}
              error={verify.isError}
              onComplete={(code) =>
                verify.mutate(code, { onError: () => setAttempt((n) => n + 1) })
              }
            />
          </Stack>
        )}
        {!expired && (
          <Text size="sm" ta="center">
            <Anchor component="button" type="button" onClick={() => setUseRecoveryCode((v) => !v)}>
              {useRecoveryCode ? "Use the authenticator app instead" : "Use a recovery code instead"}
            </Anchor>
          </Text>
        )}
      </Stack>
    </AuthCard>
  );
}
