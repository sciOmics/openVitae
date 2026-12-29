import { Alert, Button, Card, Checkbox, FileButton, Group, List, Stack, Table, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDownload, IconTableImport, IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { useApplyImport, usePreviewImport, type ImportResult } from "../../api/data";
import { SheetImportModal } from "./SheetImportModal";
import { CardTitle } from "./CardTitle";

const records = (n: number) => `${n} ${n === 1 ? "record" : "records"}`;

function changes(result: ImportResult): number {
  return Object.values(result.tables).reduce((n, t) => n + t.added + t.updated, 0);
}

function Preview({ result }: { result: ImportResult }) {
  return (
    <Table verticalSpacing={4} fz="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>File</Table.Th>
          <Table.Th ta="right">New</Table.Th>
          <Table.Th ta="right">Updated</Table.Th>
          <Table.Th ta="right">Same</Table.Th>
          <Table.Th ta="right">Problems</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {Object.entries(result.tables).map(([file, t]) => (
          <Table.Tr key={file}>
            <Table.Td>{file.replace(".csv", "").replaceAll("_", " ")}</Table.Td>
            <Table.Td ta="right">{t.added}</Table.Td>
            <Table.Td ta="right">{t.updated}</Table.Td>
            <Table.Td ta="right">{t.unchanged}</Table.Td>
            <Table.Td ta="right" c={t.rejected ? "red" : undefined}>
              {t.rejected}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

/** Export everything as CSV files, and import them back (with a preview first). */
export function DataCard() {
  const preview = usePreviewImport();
  const apply = useApplyImport();
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState(false);
  const [withPhotos, setWithPhotos] = useState(false);
  const result = apply.data ?? preview.data;
  const error = preview.error ?? apply.error;

  function choose(chosen: File | null) {
    apply.reset();
    setFile(chosen);
    if (chosen) preview.mutate(chosen);
  }

  function reset() {
    setFile(null);
    preview.reset();
    apply.reset();
  }

  return (
    <Card withBorder>
      <Stack gap="sm">
        <CardTitle>Your data</CardTitle>
        <Text size="sm" c="dimmed">
          Export everything as CSV files in a .zip that opens in any spreadsheet app. Import an
          export (or a single CSV from one) to restore a backup or move to another server, or a
          training spreadsheet (.xlsx with sheets like Runs, Body and Plan) to bring in your
          history. Importing never deletes anything, and the same file imported twice changes
          nothing. Recordings from a watch or app (FIT, GPX, TCX) are imported on the Activities
          page, or by putting them in the import folder on your server. Weigh-ins, other
          measurements and activities from another app's CSV file or spreadsheet come in with the
          columns you choose.
        </Text>
        <Group>
          <Button
            component="a"
            href={withPhotos ? "/api/v1/export?photos=true" : "/api/v1/export"}
            variant="default"
            leftSection={<IconDownload size={16} />}
          >
            Export (.zip)
          </Button>
          <FileButton
            onChange={choose}
            accept=".zip,.csv,.xlsx,application/zip,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          >
            {(props) => (
              <Button {...props} variant="default" leftSection={<IconUpload size={16} />} loading={preview.isPending}>
                Import…
              </Button>
            )}
          </FileButton>
          <Button variant="default" leftSection={<IconTableImport size={16} />} onClick={() => setSheet(true)}>
            From another app…
          </Button>
        </Group>
        <Checkbox
          label="Include meal photos"
          description="Makes the .zip much larger. Importing it brings the photos back."
          checked={withPhotos}
          onChange={(event) => setWithPhotos(event.currentTarget.checked)}
        />
        <SheetImportModal opened={sheet} onClose={() => setSheet(false)} />

        {error && <Alert color="red">{error.message}</Alert>}
        {file && result && !apply.data && (
          <Stack gap="xs">
            <Text size="sm">
              Preview of <b>{file.name}</b>. Nothing has been saved yet.
            </Text>
            <Preview result={result} />
            {result.notes.length > 0 && (
              <Alert color="blue" title="Read from the spreadsheet">
                <List size="sm">
                  {result.notes.map((note) => (
                    <List.Item key={note}>{note}</List.Item>
                  ))}
                </List>
              </Alert>
            )}
            {result.error_count > 0 ? (
              <Alert color="red" title={`${result.error_count} ${result.error_count === 1 ? "row has" : "rows have"} problems`}>
                <List size="sm">
                  {result.errors.slice(0, 10).map((e, i) => (
                    <List.Item key={i}>
                      {e.file}
                      {e.line ? `, line ${e.line}` : ""}: {e.message}
                    </List.Item>
                  ))}
                </List>
                <Text size="sm" mt="xs">
                  Nothing can be imported until these are fixed. Correct the file and choose it again.
                </Text>
              </Alert>
            ) : changes(result) === 0 ? (
              <Alert color="teal">Nothing to import: everything in this file is already here.</Alert>
            ) : (
              <Group>
                <Button
                  loading={apply.isPending}
                  onClick={() =>
                    apply.mutate(file, {
                      onSuccess: (done) => {
                        if (done.applied) notifications.show({ message: `Imported ${records(changes(done))}` });
                      },
                    })
                  }
                >
                  Import {changes(result)} {changes(result) === 1 ? "change" : "changes"}
                </Button>
                <Button variant="subtle" onClick={reset}>
                  Cancel
                </Button>
              </Group>
            )}
          </Stack>
        )}
        {apply.data?.applied && (
          <Alert color="teal" withCloseButton onClose={reset}>
            Imported {records(changes(apply.data))} from {file?.name}.
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
