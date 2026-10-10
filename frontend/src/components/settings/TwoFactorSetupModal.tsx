import {
  Alert,
  Button,
  Code,
  CopyButton,
  Group,
  Image,
  Modal,
  PasswordInput,
  PinInput,
  Stack,
  Stepper,
  Text,
} from "@mantine/core";
import { useState } from "react";
import { useBeginTwoFactorSetup, useEnableTwoFactor } from "../../api/twoFactor";
import { RecoveryCodesList } from "./RecoveryCodesList";

/** Three steps: confirm the password, scan the QR code and enter a code, save recovery codes. */
export function TwoFactorSetupModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const begin = useBeginTwoFactorSetup();
  const enable = useEnableTwoFactor();
  const [password, setPassword] = useState("");
  // Bumped after a wrong code to remount the code boxes empty, with the cursor in the first one.
  const [attempt, setAttempt] = useState(0);

  const setup = begin.data;
  const recoveryCodes = enable.data?.recovery_codes;
  const step = recoveryCodes ? 2 : setup ? 1 : 0;

  // Clear the wizard only once the closing animation has finished, so it doesn't visibly jump
  // back to the first step while fading out.
  function reset() {
    begin.reset();
    enable.reset();
    setPassword("");
    setAttempt(0);
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      onExitTransitionEnd={reset}
      title="Set up two-factor sign-in"
      closeOnClickOutside={false}
    >
      <Stepper active={step} size="xs" allowNextStepsSelect={false}>
        <Stepper.Step label="Confirm">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              begin.mutate(password);
            }}
          >
            <Stack mt="md">
              <Text size="sm">Enter your password to continue.</Text>
              {begin.isError && <Alert color="red">{begin.error.message}</Alert>}
              <PasswordInput
                label="Password"
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
              />
              <Button type="submit" loading={begin.isPending} disabled={!password}>
                Continue
              </Button>
            </Stack>
          </form>
        </Stepper.Step>

        <Stepper.Step label="Scan">
          {setup && (
            <Stack mt="md" gap="sm">
              <Text size="sm">
                Scan this code with an authenticator app (for example Aegis, 2FAS or your password
                manager), then enter the 6-digit code it shows.
              </Text>
              <Image src={setup.qr_code} alt="QR code for your authenticator app" w={200} h={200} mx="auto" />
              <Text size="xs" c="dimmed" ta="center">
                Can't scan it? Enter this key instead:
              </Text>
              <Group justify="center" gap="xs">
                <Code fz="sm">{setup.secret.match(/.{1,4}/g)?.join(" ")}</Code>
                <CopyButton value={setup.secret}>
                  {({ copied, copy }) => (
                    <Button size="compact-xs" variant="subtle" onClick={copy}>
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  )}
                </CopyButton>
              </Group>
              {enable.isError && <Alert color="red">{enable.error.message}</Alert>}
              <Group justify="center" mt="xs">
                <PinInput
                  key={attempt}
                  length={6}
                  type="number"
                  inputMode="numeric"
                  oneTimeCode
                  autoFocus
                  disabled={enable.isPending}
                  error={enable.isError}
                  onComplete={(code) =>
                    enable.mutate(code, { onError: () => setAttempt((n) => n + 1) })
                  }
                />
              </Group>
            </Stack>
          )}
        </Stepper.Step>

        <Stepper.Step label="Save codes">
          {recoveryCodes && (
            <Stack mt="md">
              <Alert color="teal">Two-factor sign-in is on.</Alert>
              <RecoveryCodesList codes={recoveryCodes} />
              <Button onClick={onClose}>I've saved my recovery codes</Button>
            </Stack>
          )}
        </Stepper.Step>
      </Stepper>
    </Modal>
  );
}
