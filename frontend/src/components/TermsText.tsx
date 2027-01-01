import { Anchor, Checkbox, Modal, Stack, Text } from "@mantine/core";
import { useState } from "react";

/**
 * The disclaimer and terms of use, as in docs/DISCLAIMER.md. Each account agrees once; raise
 * TERMS_VERSION in backend/src/openvitae/terms.py when this changes in a way people should see.
 */
export function TermsText() {
  return (
    <Stack gap="sm">
      <Text size="sm">
        openVitae is free software for keeping your own health and fitness records. By using it, you
        agree to the following.
      </Text>
      <Text size="sm">
        <b>Not medical advice.</b> openVitae is not a medical device and does not give medical advice.
        Its numbers, charts, suggestions, plans, readiness and training-load figures, and the coach's
        answers are for general information only. They can be wrong, and they are not a diagnosis or
        a treatment. Talk to a doctor or another qualified professional before starting a new exercise
        programme, diet or supplement, and about any symptom or health concern. Never ignore
        professional advice, or delay seeking it, because of something in openVitae. In an emergency,
        call your local emergency number.
      </Text>
      <Text size="sm">
        <b>Exercise at your own risk.</b> Training carries a risk of injury. You are responsible for
        deciding what is safe for you, including weights, paces, durations and rest.
      </Text>
      <Text size="sm">
        <b>No warranty.</b> openVitae is provided "as is", without warranty of any kind, express or
        implied, including the warranties of merchantability, fitness for a particular purpose and
        non-infringement, as set out in sections 15 and 16 of its licence, the{" "}
        <Anchor href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
          GNU Affero General Public License, version 3
        </Anchor>
        .
      </Text>
      <Text size="sm">
        <b>No liability.</b> To the fullest extent the law allows, the authors, contributors and
        whoever runs your server are not liable for any injury, loss or damage arising from using
        openVitae or relying on it, including lost or incorrect data.
      </Text>
      <Text size="sm">
        <b>Your data.</b> openVitae keeps your data on the server it runs on, which whoever runs it
        controls. Keep backups. Data you choose to send elsewhere (Garmin Connect, Open Food Facts,
        USDA FoodData Central, a coach's model provider, notification services) is handled under
        those services' own terms.
      </Text>
      <Text size="sm">
        These terms don't limit any rights you have under the law where you live that can't be limited
        by agreement.
      </Text>
    </Stack>
  );
}

/** The terms in a dialog, opened from a link. */
export function TermsModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Disclaimer and terms of use"
      size="lg"
      closeButtonProps={{ "aria-label": "Close" }}
    >
      <TermsText />
    </Modal>
  );
}

/** "I agree to the disclaimer and terms of use", with a link that shows them. */
export function AgreeToTerms({
  checked,
  onChange,
  error,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: React.ReactNode;
}) {
  const [reading, setReading] = useState(false);
  return (
    <>
      <Checkbox
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
        error={error}
        label={
          <>
            I understand openVitae isn't medical advice, and I agree to its{" "}
            <Anchor
              component="button"
              type="button"
              inherit
              onClick={(event) => {
                event.preventDefault();
                setReading(true);
              }}
            >
              disclaimer and terms of use
            </Anchor>
          </>
        }
      />
      <TermsModal opened={reading} onClose={() => setReading(false)} />
    </>
  );
}
