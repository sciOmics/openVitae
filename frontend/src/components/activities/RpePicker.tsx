import { Button, Input, SimpleGrid } from "@mantine/core";

const LABELS: Record<number, string> = {
  1: "Very easy",
  2: "Easy",
  3: "Easy",
  4: "Moderate",
  5: "Moderate",
  6: "Hard",
  7: "Hard",
  8: "Very hard",
  9: "Very hard",
  10: "All-out",
};

/** Rate of perceived exertion, 1 to 10. Tapping the selected value clears it. */
export function RpePicker({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <Input.Wrapper
      label={value ? `Effort: ${value} (${LABELS[value]})` : "Effort"}
      description="How hard it felt, from 1 (very easy) to 10 (all-out)"
    >
      <SimpleGrid cols={10} spacing={4} mt={6}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <Button
            key={n}
            px={0}
            size="compact-md"
            variant={value === n ? "filled" : "default"}
            aria-pressed={value === n}
            onClick={() => onChange(value === n ? null : n)}
          >
            {n}
          </Button>
        ))}
      </SimpleGrid>
    </Input.Wrapper>
  );
}
