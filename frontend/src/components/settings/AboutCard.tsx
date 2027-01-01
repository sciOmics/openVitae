import { Anchor, Card, Group, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { useServerVersion } from "../../api/about";
import { TermsModal } from "../TermsText";

/**
 * Where this copy's source code is. The GNU AGPL (section 13) asks anyone who runs a changed
 * version for other people to offer them its source, so a changed version should point to its own.
 */
const SOURCE_URL = "https://github.com/sciOmics/openVitae";

/** The version, the licence and a link to the source code, as the AGPL suggests for web apps. */
export function AboutCard() {
  const version = useServerVersion();
  const [terms, setTerms] = useState(false);
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Text fw={500}>openVitae{version.data ? ` ${version.data}` : ""}</Text>
        <Text size="sm" c="dimmed">
          Free software: you can use, share and change it under the GNU Affero General Public
          License, version 3 or later.
        </Text>
        <Text size="sm" c="dimmed">
          Not a medical device, and not medical advice: see the disclaimer and terms of use.
        </Text>
        <Group gap="lg">
          <Anchor href={SOURCE_URL} target="_blank" rel="noreferrer">
            Source code
          </Anchor>
          <Anchor href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">
            Licence
          </Anchor>
          <Anchor component="button" type="button" onClick={() => setTerms(true)}>
            Disclaimer and terms
          </Anchor>
        </Group>
      </Stack>
      <TermsModal opened={terms} onClose={() => setTerms(false)} />
    </Card>
  );
}
