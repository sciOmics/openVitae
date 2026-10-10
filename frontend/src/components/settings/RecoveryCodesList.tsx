import { Button, Code, CopyButton, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconCheck, IconCopy, IconDownload } from "@tabler/icons-react";
import { downloadText } from "../../lib/download";

/** Shows freshly issued recovery codes, which the server will never show again. */
export function RecoveryCodesList({ codes }: { codes: string[] }) {
  const text = codes.join("\n");

  return (
    <Stack gap="sm">
      <Text size="sm">
        Save these somewhere safe, such as your password manager. Each code signs you in once if
        you lose your phone. They won't be shown again.
      </Text>
      <SimpleGrid cols={2} spacing="xs">
        {codes.map((code) => (
          <Code key={code} ta="center" fz="sm">
            {code}
          </Code>
        ))}
      </SimpleGrid>
      <Group grow>
        <CopyButton value={text}>
          {({ copied, copy }) => (
            <Button
              variant="default"
              leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              onClick={copy}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          )}
        </CopyButton>
        <Button
          variant="default"
          leftSection={<IconDownload size={16} />}
          onClick={() => downloadText("openvitae-recovery-codes.txt", text + "\n")}
        >
          Download
        </Button>
      </Group>
    </Stack>
  );
}
