import { Badge, Button, Card, Group, Modal, Skeleton, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useState } from "react";
import {
  useDisableTwoFactor,
  useRegenerateRecoveryCodes,
  useTwoFactorStatus,
} from "../../api/twoFactor";
import { PasswordAndCodeForm } from "./PasswordAndCodeForm";
import { RecoveryCodesList } from "./RecoveryCodesList";
import { TwoFactorSetupModal } from "./TwoFactorSetupModal";

type OpenModal = "setup" | "disable" | "recovery-codes" | null;

export function TwoFactorCard() {
  const status = useTwoFactorStatus();
  const disable = useDisableTwoFactor();
  const regenerate = useRegenerateRecoveryCodes();
  const [modal, setModal] = useState<OpenModal>(null);

  const closeModal = () => setModal(null);
  // Cleared after the closing animation, so a dialog doesn't change while it fades out.
  function resetForms() {
    disable.reset();
    regenerate.reset();
  }

  if (!status.data) return <Skeleton h={120} />;
  const { enabled, enabled_at: enabledAt, recovery_codes_remaining: remaining } = status.data;

  return (
    <Card withBorder>
      <Stack gap="sm">
        <Group justify="space-between">
          <Text fw={500}>Two-factor sign-in</Text>
          <Badge color={enabled ? "teal" : "gray"}>{enabled ? "On" : "Off"}</Badge>
        </Group>
        {enabled ? (
          <>
            <Text size="sm" c="dimmed">
              On since {new Date(enabledAt!).toLocaleDateString()}. Signing in needs your password
              and a code from your authenticator app. {remaining} recovery{" "}
              {remaining === 1 ? "code" : "codes"} left.
            </Text>
            <Group>
              <Button variant="default" onClick={() => setModal("recovery-codes")}>
                New recovery codes
              </Button>
              <Button variant="subtle" color="red" onClick={() => setModal("disable")}>
                Turn off
              </Button>
            </Group>
          </>
        ) : (
          <>
            <Text size="sm" c="dimmed">
              Protect your health data with a code from an authenticator app on your phone, as
              well as your password.
            </Text>
            <Group>
              <Button onClick={() => setModal("setup")}>Set up</Button>
            </Group>
          </>
        )}
      </Stack>

      <TwoFactorSetupModal opened={modal === "setup"} onClose={closeModal} />

      <Modal
        opened={modal === "disable"}
        onClose={closeModal}
        onExitTransitionEnd={resetForms}
        title="Turn off two-factor sign-in"
      >
        <PasswordAndCodeForm
          submitLabel="Turn off"
          color="red"
          pending={disable.isPending}
          error={disable.error}
          onSubmit={(body) =>
            disable.mutate(body, {
              onSuccess: () => {
                closeModal();
                notifications.show({ message: "Two-factor sign-in is off." });
              },
            })
          }
        />
      </Modal>

      <Modal
        opened={modal === "recovery-codes"}
        onClose={closeModal}
        onExitTransitionEnd={resetForms}
        title="New recovery codes"
      >
        {regenerate.data ? (
          <Stack>
            <RecoveryCodesList codes={regenerate.data.recovery_codes} />
            <Button onClick={closeModal}>Done</Button>
          </Stack>
        ) : (
          <Stack>
            <Text size="sm">Your current recovery codes will stop working.</Text>
            <PasswordAndCodeForm
              submitLabel="Create new codes"
              pending={regenerate.isPending}
              error={regenerate.error}
              onSubmit={(body) => regenerate.mutate(body)}
            />
          </Stack>
        )}
      </Modal>
    </Card>
  );
}
