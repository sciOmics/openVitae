import {
  Alert,
  Button,
  FileButton,
  Group,
  List,
  Modal,
  ScrollArea,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { useActivityTypes } from "../../api/activities";
import {
  useImportSheet,
  usePreviewSheet,
  type ActivityField,
  type SheetActivityMapping,
  type SheetMapping,
  type SheetPreview,
} from "../../api/data";
import { useMetrics } from "../../api/measurements";

// The other unit a measurement's column may be in, by the metric's own unit.
const UNITS: Record<string, string[]> = { kg: ["kg", "lb"], cm: ["cm", "in"], h: ["h", "min"] };
const ORDERS = [
  { value: "ymd", label: "Year, month, day" },
  { value: "mdy", label: "Month, day, year" },
  { value: "dmy", label: "Day, month, year" },
];
const SKIP = "skip";

const FIELDS: { value: ActivityField; label: string }[] = [
  { value: "type", label: "Type" },
  { value: "title", label: "Title" },
  { value: "duration_s", label: "Duration" },
  { value: "moving_s", label: "Moving time" },
  { value: "distance_m", label: "Distance" },
  { value: "elevation_gain_m", label: "Climb" },
  { value: "avg_hr", label: "Average heart rate" },
  { value: "max_hr", label: "Max heart rate" },
  { value: "calories", label: "Calories" },
  { value: "avg_cadence", label: "Cadence" },
  { value: "rpe", label: "Effort (1 to 10)" },
  { value: "notes", label: "Notes" },
];
const DURATION_UNITS = [
  { value: "time", label: "1:02:03" },
  { value: "s", label: "seconds" },
  { value: "min", label: "minutes" },
  { value: "h", label: "hours" },
];
// The units a field's column may be in; the first is the usual one.
const FIELD_UNITS: Partial<Record<ActivityField, { value: string; label: string }[]>> = {
  duration_s: DURATION_UNITS,
  moving_s: DURATION_UNITS,
  distance_m: [
    { value: "km", label: "km" },
    { value: "mi", label: "miles" },
    { value: "m", label: "metres" },
  ],
  elevation_gain_m: [
    { value: "m", label: "metres" },
    { value: "ft", label: "feet" },
  ],
};

type Kind = "measurements" | "activities";
type Measurement = { metric: string; unit: string | null } | null;
type ActivityColumn = { field: ActivityField; unit: string | null } | null;
type Choices = {
  kind: Kind;
  dateColumn: number | null;
  timeColumn: number | null;
  order: SheetPreview["date_order"];
  measurements: Measurement[];
  activities: ActivityColumn[];
  // The type column's values, as activity types.
  types: Record<string, string>;
};

function fromPreview(preview: SheetPreview): Choices {
  const measurements: Measurement[] = preview.columns.map(() => null);
  for (const found of preview.metrics) measurements[found.column] = { metric: found.metric, unit: found.unit ?? null };
  const activities: ActivityColumn[] = preview.columns.map(() => null);
  for (const found of preview.activity_fields) activities[found.column] = { field: found.field, unit: found.unit ?? null };
  const types: Record<string, string> = {};
  for (const column of preview.values) for (const found of column.values) types[found.value] = found.type;
  // A file of activities names its kind, or its duration or distance; one of readings doesn't.
  const kind: Kind = preview.activity_fields.some((f) => ["type", "duration_s", "distance_m"].includes(f.field))
    ? "activities"
    : "measurements";
  return {
    kind,
    dateColumn: preview.date_column,
    timeColumn: kind === "activities" ? preview.activity_time_column : preview.time_column,
    order: preview.date_order,
    measurements,
    activities,
    types,
  };
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const readings = (n: number) => count(n, "reading", "readings");
const activitiesOf = (n: number) => count(n, "activity", "activities");

/** Measurements or activities from another app's CSV file or spreadsheet: say which column is
 * which, check, then import. */
export function SheetImportModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title="From another app" size="lg">
      {opened && <SheetImport onDone={onClose} />}
    </Modal>
  );
}

function SheetImport({ onDone }: { onDone: () => void }) {
  const preview = usePreviewSheet();
  const run = useImportSheet();
  const metrics = useMetrics();
  const types = useActivityTypes();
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

  const base = choices && choices.dateColumn !== null && {
    date_column: choices.dateColumn,
    time_column: choices.timeColumn,
    date_order: choices.order,
  };
  const measurementMapping: SheetMapping | null =
    base && choices.kind === "measurements"
      ? {
          ...base,
          metrics: choices.measurements.flatMap((column, i) =>
            column ? [{ column: i, metric: column.metric, unit: column.unit }] : [],
          ),
        }
      : null;
  const activityMapping: SheetActivityMapping | null =
    base && choices.kind === "activities"
      ? {
          ...base,
          fields: choices.activities.flatMap((column, i) =>
            column ? [{ column: i, field: column.field, unit: column.unit }] : [],
          ),
          types: choices.types,
        }
      : null;
  const ready =
    file &&
    ((measurementMapping && measurementMapping.metrics.length > 0) ||
      (activityMapping && activityMapping.fields.length > 0));
  const what = choices?.kind === "activities" ? activitiesOf : readings;

  function send(dryRun: boolean, onSuccess?: (applied: boolean, total: number) => void) {
    const done = {
      onSuccess: (result: { applied: boolean; added: number; updated: number }) =>
        onSuccess?.(result.applied, result.added + result.updated),
    };
    if (measurementMapping) run.mutate({ kind: "measurements", file: file!, mapping: measurementMapping, dryRun }, done);
    else if (activityMapping) run.mutate({ kind: "activities", file: file!, mapping: activityMapping, dryRun }, done);
  }

  const columnOptions = sheet?.columns.map((name, i) => ({ value: String(i), label: name })) ?? [];
  const typeColumn = choices?.activities.findIndex((column) => column?.field === "type") ?? -1;
  const typeValues = sheet?.values.find((v) => v.column === typeColumn)?.values ?? [];

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        A CSV file or spreadsheet with a row of column names and a date on each row: readings such as
        body weight or resting heart rate, or activities from a running or cycling app.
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

          <SegmentedControl
            aria-label="What the file holds"
            data={[
              { value: "measurements", label: "Measurements" },
              { value: "activities", label: "Activities" },
            ]}
            value={choices.kind}
            onChange={(value) => {
              const kind = value as Kind;
              const timeColumn = kind === "activities" ? sheet.activity_time_column : sheet.time_column;
              change({ kind, timeColumn });
            }}
          />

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
              if (choices.kind === "activities") {
                const column = choices.activities[i];
                const units = column ? FIELD_UNITS[column.field] : undefined;
                return (
                  <Group key={i} gap="xs" wrap="nowrap">
                    <Text size="sm" style={{ flex: "1 1 30%", minWidth: 0 }} truncate>
                      {name}
                    </Text>
                    <Select
                      aria-label={`What ${name} holds`}
                      data={[{ value: SKIP, label: "Leave out" }, ...FIELDS]}
                      value={column?.field ?? SKIP}
                      onChange={(value) => {
                        const activities = [...choices.activities];
                        const field = value && value !== SKIP ? (value as ActivityField) : null;
                        // Each field from one column: choosing it here leaves out the other.
                        if (field) activities.forEach((other, j) => other?.field === field && (activities[j] = null));
                        activities[i] = field ? { field, unit: FIELD_UNITS[field]?.[0].value ?? null } : null;
                        change({ activities });
                      }}
                      allowDeselect={false}
                      style={{ flex: "1 1 45%" }}
                    />
                    {units && column ? (
                      <Select
                        aria-label={`Unit of ${name}`}
                        data={units}
                        value={column.unit ?? units[0].value}
                        onChange={(value) => {
                          const activities = [...choices.activities];
                          activities[i] = { ...column, unit: value };
                          change({ activities });
                        }}
                        allowDeselect={false}
                        style={{ flex: "0 0 100px" }}
                      />
                    ) : (
                      <div style={{ flex: "0 0 100px" }} />
                    )}
                  </Group>
                );
              }
              const column = choices.measurements[i];
              const own = metrics.data?.find((m) => m.key === column?.metric)?.unit ?? "";
              const units = UNITS[own];
              return (
                <Group key={i} gap="xs" wrap="nowrap">
                  <Text size="sm" style={{ flex: "1 1 30%", minWidth: 0 }} truncate>
                    {name}
                  </Text>
                  <Select
                    aria-label={`What ${name} holds`}
                    data={[
                      { value: SKIP, label: "Leave out" },
                      ...(metrics.data ?? []).filter((m) => !m.archived).map((m) => ({ value: m.key, label: m.name })),
                    ]}
                    value={column?.metric ?? SKIP}
                    onChange={(value) => {
                      const measurements = [...choices.measurements];
                      const unit = metrics.data?.find((m) => m.key === value)?.unit ?? "";
                      const chosen = value && value !== SKIP ? value : null;
                      measurements[i] = chosen ? { metric: chosen, unit: UNITS[unit] ? unit : null } : null;
                      change({ measurements });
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
                        const measurements = [...choices.measurements];
                        measurements[i] = { ...column, unit: value };
                        change({ measurements });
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

          {choices.kind === "activities" && typeValues.length > 0 && (
            <Stack gap={6}>
              <Text size="sm" fw={500}>
                Kinds of activity in {sheet.columns[typeColumn]}
              </Text>
              {typeValues.map(({ value, count: rows }) => (
                <Group key={value} gap="xs" wrap="nowrap">
                  <Text size="sm" style={{ flex: "1 1 45%", minWidth: 0 }} truncate>
                    {value}{" "}
                    <Text span c="dimmed" size="xs">
                      ×{rows}
                    </Text>
                  </Text>
                  <Select
                    aria-label={`What ${value} is`}
                    data={(types.data ?? [])
                      .filter((t) => !t.archived)
                      .map((t) => ({ value: t.key, label: t.name }))}
                    value={choices.types[value] ?? "other"}
                    onChange={(key) => key && change({ types: { ...choices.types, [value]: key } })}
                    allowDeselect={false}
                    searchable
                    style={{ flex: "1 1 55%" }}
                  />
                </Group>
              ))}
            </Stack>
          )}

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
              <Alert color="teal">
                Nothing to import: {choices.kind === "activities" ? "these activities are" : "these readings are"} all
                here already.
              </Alert>
            ) : (
              <Text size="sm">
                Adds {what(checked.added)}
                {checked.updated > 0 && `, changes ${what(checked.updated)}`}
                {checked.unchanged > 0 && `; ${what(checked.unchanged)} already here`}
                {checked.skipped > 0 &&
                  `; leaves out ${what(checked.skipped)} you have already, logged by hand or recorded`}
                . Nothing is saved yet.
              </Text>
            ))}

          <Group>
            {checked && checked.error_count === 0 && checked.added + checked.updated > 0 ? (
              <Button
                loading={run.isPending}
                onClick={() =>
                  send(false, (applied, total) => {
                    if (!applied) return;
                    notifications.show({ message: `Imported ${what(total)}` });
                    onDone();
                  })
                }
              >
                Import {what(checked.added + checked.updated)}
              </Button>
            ) : (
              <Button variant="default" loading={run.isPending} disabled={!ready} onClick={() => send(true)}>
                Check
              </Button>
            )}
          </Group>
        </>
      )}
    </Stack>
  );
}
