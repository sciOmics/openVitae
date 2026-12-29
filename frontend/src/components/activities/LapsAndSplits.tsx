import { Card, SegmentedControl, Stack, Table, Text } from "@mantine/core";
import { useState } from "react";
import type { Lap } from "../../api/client";
import { splits, type Columns } from "../../lib/streams";
import {
  formatDuration,
  metresToUnit,
  METRES_PER_MILE,
  type DistanceUnit,
} from "../../lib/units";

// Numbers line up in columns, and cells never wrap on a phone.
const CELL = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;

type Row = {
  key: string;
  label: string;
  distanceM: number | null;
  seconds: number | null;
  avgHr: number | null;
  gainM: number | null;
  lossM: number | null;
  rest?: boolean;
};

function climbText(gain: number | null, loss: number | null): string {
  if (gain == null && loss == null) return "–";
  return `+${Math.round(gain ?? 0)} −${Math.round(loss ?? 0)}`;
}

/** Pace per kilometre or mile ("4:32"), or speed in km/h or mph ("28.4"). */
function rate(row: Row, unit: DistanceUnit, showSpeed: boolean): string {
  if (!row.seconds || !row.distanceM) return "–";
  const metresPerSecond = row.distanceM / row.seconds;
  const unitMetres = unit === "km" ? 1000 : METRES_PER_MILE;
  return showSpeed
    ? ((metresPerSecond * 3600) / unitMetres).toFixed(1)
    : formatDuration(unitMetres / metresPerSecond);
}

function RowsTable({
  rows,
  kind,
  unit,
  showSpeed,
}: {
  rows: Row[];
  kind: "splits" | "laps";
  unit: DistanceUnit;
  showSpeed: boolean;
}) {
  const hasHr = rows.some((r) => r.avgHr != null);
  const hasClimb = rows.some((r) => r.gainM != null || r.lossM != null);
  // A whole kilometre's time is its pace, so splits need neither distance nor time.
  const laps = kind === "laps";
  const rateHeader = showSpeed ? (unit === "km" ? "km/h" : "mph") : `Pace /${unit}`;
  return (
    <Table verticalSpacing={6} horizontalSpacing={6} fz="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>{laps ? "Lap" : unit === "km" ? "Km" : "Mile"}</Table.Th>
          {laps && <Table.Th ta="right">{unit}</Table.Th>}
          {laps && <Table.Th ta="right">Time</Table.Th>}
          <Table.Th ta="right">{rateHeader}</Table.Th>
          {hasHr && <Table.Th ta="right">HR</Table.Th>}
          {hasClimb && <Table.Th ta="right">Climb m</Table.Th>}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.map((row) => (
          <Table.Tr key={row.key} c={row.rest ? "dimmed" : undefined}>
            <Table.Td style={CELL}>{row.label}</Table.Td>
            {laps && (
              <Table.Td ta="right" style={CELL}>
                {row.distanceM != null ? metresToUnit(row.distanceM, unit).toFixed(2) : "–"}
              </Table.Td>
            )}
            {laps && (
              <Table.Td ta="right" style={CELL}>
                {row.seconds != null ? formatDuration(row.seconds) : "–"}
              </Table.Td>
            )}
            <Table.Td ta="right" style={CELL}>
              {rate(row, unit, showSpeed)}
            </Table.Td>
            {hasHr && (
              <Table.Td ta="right" style={CELL}>
                {row.avgHr != null ? Math.round(row.avgHr) : "–"}
              </Table.Td>
            )}
            {hasClimb && (
              <Table.Td ta="right" style={CELL}>
                {climbText(row.gainM, row.lossM)}
              </Table.Td>
            )}
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function lapRows(laps: Lap[]): Row[] {
  return laps.map((lap) => ({
    key: String(lap.position),
    label: lap.intensity === "rest" ? `${lap.position + 1} rest` : String(lap.position + 1),
    distanceM: lap.distance_m,
    seconds: lap.moving_s ?? lap.duration_s,
    avgHr: lap.avg_hr,
    gainM: lap.elevation_gain_m,
    lossM: lap.elevation_loss_m,
    rest: lap.intensity === "rest",
  }));
}

/**
 * Splits for each kilometre or mile, worked out from the samples, and the laps as the device
 * recorded them (manual laps, intervals, auto laps).
 */
export function LapsAndSplits({
  laps,
  columns,
  unit,
  showSpeed,
}: {
  laps: Lap[];
  columns: Columns | undefined;
  unit: DistanceUnit;
  showSpeed: boolean;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const unitMetres = unit === "km" ? 1000 : METRES_PER_MILE;
  const splitRows: Row[] = columns
    ? splits(columns, unit).map((s) => ({
        key: String(s.number),
        // The last split is usually part of a unit: say how much.
        label:
          Math.abs(s.distanceM - unitMetres) < 1
            ? String(s.number)
            : `${metresToUnit(s.distanceM, unit).toFixed(2)}`,
        distanceM: s.distanceM,
        seconds: s.seconds,
        avgHr: s.avgHr,
        gainM: s.gainM,
        lossM: s.lossM,
      }))
    : [];
  // One lap is the whole activity again: not worth a table.
  const lapList = laps.length > 1 ? lapRows(laps) : [];
  const views = [
    ...(splitRows.length > 1 ? [{ value: "splits", label: `Splits (${unit})` }] : []),
    ...(lapList.length > 0 ? [{ value: "laps", label: `Laps (${lapList.length})` }] : []),
  ];
  const view = views.find((v) => v.value === chosen)?.value ?? views[0]?.value;
  if (!view) return null;

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        {views.length > 1 ? (
          <SegmentedControl data={views} value={view} onChange={setChosen} size="xs" />
        ) : (
          <Text fw={600}>{views[0].label}</Text>
        )}
        <RowsTable
          rows={view === "splits" ? splitRows : lapList}
          kind={view === "splits" ? "splits" : "laps"}
          unit={unit}
          showSpeed={showSpeed}
        />
      </Stack>
    </Card>
  );
}
