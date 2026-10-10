import {
  Alert,
  Button,
  FileButton,
  Group,
  List,
  Modal,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { useImportSheet, usePreviewSheet, type SheetMapping, type SheetPreview } from "../../api/data";
import { useMetrics } from "../../api/measurements";

// The other unit a column may be in, by the metric's own unit.
const UNITS: Record<string, string[]> = { kg: ["kg", "lb"], cm: ["cm", "in"], h: ["h", "min"] };
const ORDERS = [
  { value: "ymd", label: "Year, month, day" },
  { value: "mdy", label: "Month, day, year" },
  { value: "dmy", label: "Day, month, year" },
];
const SKIP = "skip";

type Column = { metric: string; unit: string | null } | null;
type Choices = {
  dateColumn: number | null;
  timeColumn: number | null;
  order: SheetPreview["date_order"];
  columns: Column[];
};

function fromPreview(preview: SheetPreview): Choices {
  const columns: Column[] = preview.columns.map(() => null);
  for (const found of preview.metrics) columns[found.column] = { metric: found.metric, unit: found.unit ?? null };
  return { dateColumn: preview.date_column, timeColumn: preview.time_column, order: preview.date_order, columns };
}

const readings = (n: number) => `${n.toLocaleString()} ${n === 1 ? "reading" : "readings"}`;

/** Weigh-ins and other measurements from another app's CSV file or spreadsheet: say which
 * column is which, check, then import. */
export function SheetImportModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title="Measurements from another app" size="lg">
      {opened && <SheetImport onDone={onClose} />}
    </Modal>
  );
}

function SheetImport({ onDone }: { onDone: () => void }) {
  const preview = usePreviewSheet();
  const run = useImportSheet();
  const metrics = useMetrics();
  const [file, setFile] = useState<File | null>(null);
  const [choices, setChoices] = useState<Choices | null>(null);
  const sheet = preview.data;
  const checked = run.data && !run.data.applied ? run.data : null;
  const error = preview.error ?? run.error;

  function choose(chosen: File | null) {
    setFile(chosen);
    setChoices(null);
    run.reset();
    if (chosen) preview.mutate(chosen, { onSuccess: (found) => setChoices(fromPreview(found)) });
  }

  // Any change asks for a new check.
  function change(next: Partial<Choices>) {
    setChoices((current) => (current ? { ...current, ...next } : current));
    run.reset();
  }

  const mapping: SheetMapping | null =
    choices && choices.dateColumn !== null
      ? {
          date_column: choices.dateColumn,
          time_column: choices.timeColumn,
          date_order: choices.order,
          metrics: choices.columns.flatMap((column, i) =>
            column ? [{ column: i, metric: column.metric, unit: column.unit }] : [],
          ),
        }
      : null;
  const ready = file && mapping && mapping.metrics.length > 0;
  const metricOptions = [
    { value: SKIP, label: "Leave out" },
    ...(metrics.data ?? [])
      .filter((m) => !m.archived)
      .map((m) => ({ value: m.key, label: m.name })),
  ];
  const columnOptions = sheet?.columns.map((name, i) => ({ value: String(i), label: name })) ?? [];

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        A CSV file or spreadsheet with a row of column names, a date on each row, and readings such
        as body weight, body fat or resting heart rate.
      </Text>
      <Group>
        <FileButton onChange={choose} accept=".csv,.txt,.xlsx,text/csv">
          {(props) => (
            <Button {...props} variant="default" leftSection={<IconUpload size={16} />} loading={preview.isPending}>
              {file ? "Another file…" : "Choose a file…"}
            </Button>
          )}
        </FileButton>
        {file && <Text size="sm">{file.name}</Text>}
      </Group>
      {error && <Alert color="red">{error.message}</Alert>}

      {sheet && choices && (
        <>
          <ScrollArea type="auto" offsetScrollbars>
            <Table fz="xs" verticalSpacing={2} withTableBorder style={{ whiteSpace: "nowrap" }}>
              <Table.Thead>
                <Table.Tr>
                  {sheet.columns.map((name, i) => (
                    <Table.Th key={i}>{name}</Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {sheet.sample.map((row, r) => (
                  <Table.Tr key={r}>
                    {row.map((cell, i) => (
                      <Table.Td key={i}>{cell}</Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea>
          <Text size="xs" c="dimmed">
            The first {sheet.sample.length} of {sheet.rows.toLocaleString()} rows.
          </Text>

          <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="xs">
            <Select
              label="Date column"
              data={columnOptions}
              value={choices.dateColumn === null ? null : String(choices.dateColumn)}
              onChange={(value) => change({ dateColumn: value === null ? null : Number(value) })}
              allowDeselect={false}
            />
            <Select
              label="Time column"
              placeholder="With the date, or none"
              data={columnOptions.filter((o) => Number(o.value) !== choices.dateColumn)}
              value={choices.timeColumn === null ? null : String(choices.timeColumn)}
              onChange={(value) => change({ timeColumn: value === null ? null : Number(value) })}
              clearable
            />
            <Select
              label="Dates are written"
              data={ORDERS}
              value={choices.order}
              onChange={(value) => value && change({ order: value as Choices["order"] })}
              allowDeselect={false}
            />
          </SimpleGrid>

          <Stack gap={6}>
            <Text size="sm" fw={500}>
              What each column holds
            </Text>
            {sheet.columns.map((name, i) => {
              if (i === choices.dateColumn || i === choices.timeColumn) return null;
              const column = choices.columns[i];
              const own = metrics.data?.find((m) => m.key === column?.metric)?.unit ?? "";
              const units = UNITS[own];
              return (
                <Group key={i} gap="xs" wrap="nowrap">
                  <Text size="sm" style={{ flex: "1 1 30%", minWidth: 0 }} truncate>
                    {name}
                  </Text>
                  <Select
                    aria-label={`What ${name} holds`}
                    data={metricOptions}
                    value={column?.metric ?? SKIP}
                    onChange={(value) => {
                      const columns = [...choices.columns];
                      const unit = metrics.data?.find((m) => m.key === value)?.unit ?? "";
                      const chosen = value && value !== SKIP ? value : null;
                      columns[i] = chosen ? { metric: chosen, unit: UNITS[unit] ? unit : null } : null;
                      change({ columns });
                    }}
                    allowDeselect={false}
                    style={{ flex: "1 1 45%" }}
                  />
                  {units && column ? (
                    <Select
                      aria-label={`Unit of ${name}`}
                      data={units}
                      value={column.unit ?? own}
                      onChange={(value) => {
                        const columns = [...choices.columns];
                        columns[i] = { ...column, unit: value };
                        change({ columns });
                      }}
                      allowDeselect={false}
                      style={{ flex: "0 0 80px" }}
                    />
                  ) : (
                    <div style={{ flex: "0 0 80px" }} />
                  )}
                </Group>
              );
            })}
          </Stack>

          {checked &&
            (checked.error_count > 0 ? (
              <Alert color="red" title={`${checked.error_count} ${checked.error_count === 1 ? "problem" : "problems"}`}>
                <List size="sm">
                  {checked.errors.slice(0, 10).map((problem) => (
                    <List.Item key={problem}>{problem}</List.Item>
                  ))}
                </List>
                <Text size="sm" mt="xs">
                  Nothing can be imported until these are fixed: change the columns, or the file.
                </Text>
              </Alert>
            ) : checked.added + checked.updated === 0 ? (
              <Alert color="teal">Nothing to import: these readings are all here already.</Alert>
            ) : (
              <Text size="sm">
                Adds {readings(checked.added)}
                {checked.updated > 0 && `, changes ${readings(checked.updated)}`}
                {checked.unchanged > 0 && `; ${readings(checked.unchanged)} already here`}. Nothing is
                saved yet.
              </Text>
            ))}

          <Group>
            {checked && checked.error_count === 0 && checked.added + checked.updated > 0 ? (
              <Button
                loading={run.isPending}
                onClick={() =>
                  run.mutate(
                    { file: file!, mapping: mapping!, dryRun: false },
                    {
                      onSuccess: (done) => {
                        if (!done.applied) return;
                        notifications.show({ message: `Imported ${readings(done.added + done.updated)}` });
                        onDone();
                      },
                    },
                  )
                }
              >
                Import {readings(checked.added + checked.updated)}
              </Button>
            ) : (
              <Button
                variant="default"
                loading={run.isPending}
                disabled={!ready}
                onClick={() => run.mutate({ file: file!, mapping: mapping!, dryRun: true })}
              >
                Check
              </Button>
            )}
          </Group>
        </>
      )}
    </Stack>
  );
}
