import { Input, SegmentedControl, type SegmentedControlProps } from "@mantine/core";

/** A labelled set of buttons for picking one option. */
export function Choice({ label, ...props }: { label: string } & SegmentedControlProps) {
  return (
    <Input.Wrapper label={label}>
      <SegmentedControl fullWidth {...props} />
    </Input.Wrapper>
  );
}
