import { Group, NumberInput, TextInput } from "@mantine/core";
import type { SetShape, SetValues } from "../../lib/sets";

/** The inputs one set needs: its count (reps, time or distance) and its load, if any. */
export function SetFields({
  shape,
  implements: implementCount,
  values,
  onChange,
  countError,
}: {
  shape: SetShape;
  implements: number;
  values: SetValues;
  onChange: (values: SetValues) => void;
  countError?: boolean;
}) {
  const side = shape.per_side ? " / side" : "";
  const set = (patch: Partial<SetValues>) => onChange({ ...values, ...patch });
  const error = countError ? "Required" : undefined;

  return (
    <Group gap="xs" align="flex-start" wrap="nowrap">
      {shape.counts === "reps" && (
        <NumberInput
          label={`Reps${side}`}
          value={values.reps}
          onChange={(reps) => set({ reps })}
          min={0}
          max={1000}
          allowDecimal={false}
          inputMode="numeric"
          hideControls
          error={error}
          w={88}
        />
      )}
      {shape.counts === "time" && (
        <TextInput
          label={`Time${side}`}
          placeholder="m:ss"
          value={values.duration}
          onChange={(event) => set({ duration: event.currentTarget.value })}
          // The iPhone number keypad with "." has no colon: "1.30" reads as 1:30.
          inputMode="decimal"
          error={error}
          w={88}
        />
      )}
      {shape.counts === "distance" && (
        <NumberInput
          label="Metres"
          value={values.distance}
          onChange={(distance) => set({ distance })}
          min={0}
          inputMode="decimal"
          hideControls
          error={error}
          w={96}
        />
      )}
      {shape.load === "weight" && (
        <NumberInput
          label={implementCount > 1 ? `${values.unit} each` : values.unit}
          value={values.weight}
          onChange={(weight) => set({ weight })}
          min={0}
          decimalScale={2}
          inputMode="decimal"
          hideControls
          w={96}
        />
      )}
      {shape.load === "level" && (
        <TextInput
          label="Level"
          placeholder="#7 or band"
          value={values.level}
          onChange={(event) => set({ level: event.currentTarget.value })}
          w={110}
        />
      )}
    </Group>
  );
}
