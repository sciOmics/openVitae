import { Alert, Anchor, Button, Center, Loader, PasswordInput, Stack, Text, TextInput } from "@mantine/core";
import { useForm } from "@mantine/form";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useCheckLink, useJoin, useLogout, useResetPassword } from "../api/auth";
import { AuthCard } from "../components/AuthCard";
import { AgreeToTerms } from "../components/TermsText";
import { tokenFromHash } from "../lib/accountLinks";

const MIN_PASSWORD_LENGTH = 12;
const USERNAME = /^[A-Za-z0-9_.-]{3,64}$/;

const passwordRules = {
  password: (value: string) => (value.length >= MIN_PASSWORD_LENGTH ? null : `At least ${MIN_PASSWORD_LENGTH} characters`),
  confirm: (value: string, values: { password: string }) =>
    value === values.password ? null : "Passwords don't match",
};

/** The token from the link's address, read once: it stays if the address changes later. */
function useLinkToken(): string {
  const location = useLocation();
  const [token] = useState(() => tokenFromHash(location.hash));
  return token;
}

/** Waiting for the server to say what the link is, or saying it can't be used. */
function LinkStatus({ error, kind }: { error: Error | null; kind: "invite" | "reset" }) {
  if (!error) {
    return (
      <Center py="md">
        <Loader />
      </Center>
    );
  }
  return (
    <Stack>
      <Alert color="red">{error.message}</Alert>
      <Text size="sm">
        {kind === "invite"
          ? "Ask whoever invited you for a new invite."
          : "Ask whoever runs this server for a new reset link."}
      </Text>
      <Anchor component={Link} to="/login" size="sm">
        Sign in instead
      </Anchor>
    </Stack>
  );
}

/** Opened from an invite: choose a username and password, and you're in. */
export function JoinPage() {
  const token = useLinkToken();
  const link = useCheckLink(token);
  const navigate = useNavigate();
  const join = useJoin(() => navigate("/", { replace: true }));
  const [agreed, setAgreed] = useState(false);
  const [mustAgree, setMustAgree] = useState(false);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { display_name: "", username: "", password: "", confirm: "" },
    validate: {
      display_name: (value) => (value.trim() ? null : "Enter your name"),
      username: (value) =>
        USERNAME.test(value) ? null : "3–64 characters: letters, numbers, dots, dashes or underscores",
      ...passwordRules,
    },
  });
  const invite = link.data?.kind === "invite" ? link.data : null;
  const error = !token ? new Error("This link isn't complete: open it again from the message it came in.") : link.error;
  return (
    <AuthCard
      subtitle={invite ? `${invite.from_name} invited you. Make your account.` : "Make your account."}
    >
      {!invite ? (
        <LinkStatus error={error ?? (link.data ? new Error("This link isn't an invite.") : null)} kind="invite" />
      ) : (
        <form
          onSubmit={form.onSubmit(({ display_name, username, password }) => {
            if (!agreed) return setMustAgree(true);
            join.mutate({
              token,
              display_name,
              username,
              password,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              accept_terms: true,
            });
          })}
        >
          <Stack>
            {join.isError && <Alert color="red">{join.error.message}</Alert>}
            <Text size="sm" c="dimmed">
              Your data is yours: no one else on this server sees what you log.
            </Text>
            <TextInput label="Your name" autoComplete="name" key={form.key("display_name")} {...form.getInputProps("display_name")} />
            <TextInput
              label="Username"
              description="What you'll sign in with"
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
            <PasswordInput label="Repeat password" autoComplete="new-password" key={form.key("confirm")} {...form.getInputProps("confirm")} />
            <AgreeToTerms
              checked={agreed}
              onChange={(value) => {
                setAgreed(value);
                setMustAgree(false);
              }}
              error={mustAgree ? "Agree to the terms to go on" : undefined}
            />
            <Button type="submit" loading={join.isPending} fullWidth mt="xs">
              Create account
            </Button>
          </Stack>
        </form>
      )}
    </AuthCard>
  );
}

/** Opened from a reset link: choose a new password, then sign in with it. */
export function ResetPasswordPage() {
  const token = useLinkToken();
  const link = useCheckLink(token);
  const reset = useResetPassword();
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { password: "", confirm: "" },
    validate: passwordRules,
  });
  const found = link.data?.kind === "reset" ? link.data : null;
  const error = !token ? new Error("This link isn't complete: open it again from the message it came in.") : link.error;
  if (reset.isSuccess) {
    return (
      <AuthCard subtitle="Your new password is set.">
        <Stack>
          <Text size="sm">You've been signed out everywhere else. Sign in with the new password.</Text>
          <Button component={Link} to="/login" fullWidth>
            Sign in
          </Button>
        </Stack>
      </AuthCard>
    );
  }
  return (
    <AuthCard subtitle={found ? `Choose a new password for ${found.username}.` : "Choose a new password."}>
      {!found ? (
        <LinkStatus error={error ?? (link.data ? new Error("This isn't a reset link.") : null)} kind="reset" />
      ) : (
        <form onSubmit={form.onSubmit(({ password }) => reset.mutate({ token, password }))}>
          <Stack>
            {reset.isError && <Alert color="red">{reset.error.message}</Alert>}
            <PasswordInput
              label="New password"
              description={`At least ${MIN_PASSWORD_LENGTH} characters.`}
              autoComplete="new-password"
              key={form.key("password")}
              {...form.getInputProps("password")}
            />
            <PasswordInput label="Repeat password" autoComplete="new-password" key={form.key("confirm")} {...form.getInputProps("confirm")} />
            <Button type="submit" loading={reset.isPending} fullWidth mt="xs">
              Set password
            </Button>
          </Stack>
        </form>
      )}
    </AuthCard>
  );
}

/** An invite or reset link opened while someone is signed in on this browser. */
export function SignedInLinkPage({ username }: { username: string }) {
  const logout = useLogout();
  return (
    <AuthCard subtitle={`You're signed in as ${username}.`}>
      <Stack>
        <Text size="sm">
          This link is for making an account or setting a password, so it needs nobody signed in here.
          Sign out, and the link opens.
        </Text>
        <Button loading={logout.isPending} onClick={() => logout.mutate()} fullWidth>
          Sign out
        </Button>
        <Anchor component={Link} to="/" size="sm" ta="center">
          Back to the app
        </Anchor>
      </Stack>
    </AuthCard>
  );
}
