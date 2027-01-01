import { Group, Input, Text, TextInput } from "@mantine/core";
import { useState } from "react";
import { formatMinute } from "../lib/fuel";
import { formatDuration, parseDuration } from "../lib/units";

/** Which boxes a time is typed in: hours, minutes and seconds, or two of them. */
export type DurationParts = "hms" | "ms" | "hm";

type Boxes = { h: string; m: string; s: string };

const NAMES = { h: "Hours", m: "Minutes", s: "Seconds" } as const;
const UNITS = { h: "h", m: "min", s: "s" } as const;

function seconds(value: string, parts: DurationParts): number | null {
  if (parts !== "hm") return parseDuration(value, "seconds");
  const clock = /^(\d+):(\d{1,2})$/.exec(value.trim());
  if (clock) return (Number(clock[1]) * 60 + Number(clock[2])) * 60;
  return /^\d+$/.test(value.trim()) ? Number(value.trim()) * 60 : null;
}

function boxesOf(value: string, parts: DurationParts): Boxes {
  const total = seconds(value, parts);
  if (total === null) return { h: "", m: "", s: "" };
  const rounded = Math.round(total);
  const h = Math.floor(rounded / 3600);
  const m = Math.floor((rounded % 3600) / 60);
  const s = rounded % 60;
  if (parts === "ms") return { h: "", m: String(h * 60 + m), s: String(s) };
  return { h: h ? String(h) : "", m: String(m), s: parts === "hm" ? "" : String(s) };
}

/** The text a form keeps: "1:05:30" (or "65:30" read the same way), or "1:05" for hours and minutes. */
function textOf(boxes: Boxes, parts: DurationParts): string {
  const used = parts === "hms" ? [boxes.h, boxes.m, boxes.s] : parts === "ms" ? [boxes.m, boxes.s] : [boxes.h, boxes.m];
  if (used.every((part) => part === "")) return "";
  const total = Number(boxes.h || 0) * 3600 + Number(boxes.m || 0) * 60 + Number(boxes.s || 0);
  return parts === "hm" ? formatMinute(Math.round(total / 60)) : formatDuration(total);
}

/**
 * A length of time typed in separate boxes, each on the number keypad: phones' number keypads
 * have no colon. The form still holds the time as text ("1:05:30"), so it is read as before.
 * Minutes past 59 are fine ("90 min" is 1:30:00).
 */
export function DurationInput({
  label,
  description,
  error,
  value = "",
  onChange,
  parts = "hms",
  required,
}: {
  label: string;
  description?: string;
  error?: React.ReactNode;
  value?: string;
  onChange: (value: string) => void;
  parts?: DurationParts;
  required?: boolean;
}) {
  const [boxes, setBoxes] = useState<Boxes>(() => boxesOf(value, parts));
  // A new value from outside (a reset, a suggestion) replaces what the boxes show; typing keeps
  // the two in step, so "90" minutes stays 90 rather than turning into 1 h 30.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (textOf(boxes, parts) !== value) setBoxes(boxesOf(value, parts));
  }

  const keys = (parts === "hms" ? ["h", "m", "s"] : parts === "ms" ? ["m", "s"] : ["h", "m"]) as (keyof Boxes)[];
  const type = (key: keyof Boxes, text: string) => {
    const next = { ...boxes, [key]: text.replace(/\D/g, "").slice(0, key === "h" ? 2 : 3) };
    setBoxes(next);
    onChange(textOf(next, parts));
  };

  return (
    <Input.Wrapper label={label} description={description} error={error} required={required}>
      <Group gap={6} wrap="nowrap" role="group" aria-label={label} mt={description ? 4 : 0}>
        {keys.map((key) => (
          <TextInput
            key={key}
            aria-label={NAMES[key]}
            value={boxes[key]}
            onChange={(event) => type(key, event.currentTarget.value)}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            placeholder={key === "h" ? "0" : "00"}
            error={Boolean(error)}
            rightSection={
              <Text size="sm" c="dimmed" aria-hidden>
                {UNITS[key]}
              </Text>
            }
            rightSectionWidth={key === "m" ? 38 : 26}
            w={key === "m" ? 80 : 64}
            styles={{ input: { textAlign: "right" } }}
          />
        ))}
      </Group>
    </Input.Wrapper>
  );
}
