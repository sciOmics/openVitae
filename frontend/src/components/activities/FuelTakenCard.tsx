import {
  ActionIcon,
  Alert,
  Button,
  Card,
  Group,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconPlus, IconX } from "@tabler/icons-react";
import { useState } from "react";
import type { Activity } from "../../api/client";
import { useActivityFuel, useAddFuelTaken, useFuel, useRemoveFuelTaken } from "../../api/fuel";
import { formatMinute, fuelName, parseMinute } from "../../lib/fuel";

const OTHER = "other";

function amount(value: number | null | undefined, unit: string): string | null {
  return value ? `${Math.round(value)} ${unit}` : null;
}

/** Pick a product from the fuel library (or name something else), how much, and when. */
function AddFuel({ activityId, onDone }: { activityId: string; onDone: () => void }) {
  const library = useFuel();
  const add = useAddFuelTaken(activityId);
  const [productId, setProductId] = useState<string | null>(null);
  const [servings, setServings] = useState<number | string>(1);
  const [at, setAt] = useState("");
  const [name, setName] = useState("");
  const [carbs, setCarbs] = useState<number | string>("");
  // Made once, so saving again after a failure doesn't log it twice.
  const [id] = useState(() => crypto.randomUUID());
  const minute = parseMinute(at);
  const other = productId === OTHER;
  const ready = (productId && !other) || (other && name.trim());
  const options = [
    ...(library.data ?? []).filter((p) => !p.archived).map((p) => ({ value: p.id, label: fuelName(p) })),
    { value: OTHER, label: "Something else" },
  ];

  return (
    <Stack>
      {add.error && <Alert color="red">{add.error.message}</Alert>}
      <Select
        label="What"
        placeholder="From your fuel library"
        data={options}
        searchable
        value={productId}
        onChange={setProductId}
        data-autofocus
      />
      {other && (
        <SimpleGrid cols={2} spacing="xs">
          <TextInput label="Name" value={name} onChange={(e) => setName(e.currentTarget.value)} />
          <NumberInput label="Carbs" suffix=" g" min={0} max={500} value={carbs} onChange={setCarbs} />
        </SimpleGrid>
      )}
      <SimpleGrid cols={2} spacing="xs">
        <NumberInput
          label="Servings"
          min={0.25}
          max={50}
          step={0.5}
          decimalScale={2}
          value={servings}
          onChange={setServings}
        />
        <TextInput
          label="When"
          description="Minutes in, or h:mm"
          placeholder="0:45"
          value={at}
          onChange={(e) => setAt(e.currentTarget.value)}
          error={at.trim() && minute === null ? "Like 45 or 1:05" : null}
        />
      </SimpleGrid>
      <Group>
        <Button
          loading={add.isPending}
          disabled={!ready || Number(servings) <= 0 || (at.trim() !== "" && minute === null)}
          onClick={() =>
            add.mutate(
              {
                id,
                fuel_id: other ? null : productId,
                name: other ? name.trim() : null,
                carbs_g: other && carbs !== "" ? Number(carbs) : null,
                servings: Number(servings),
                minute,
              },
              { onSuccess: onDone },
            )
          }
        >
          Add
        </Button>
      </Group>
    </Stack>
  );
}

/** Gels, drinks and food taken during an activity, with carbs and sodium an hour. */
export function FuelTakenCard({ activity }: { activity: Activity }) {
  const fuel = useActivityFuel(activity.id);
  const remove = useRemoveFuelTaken(activity.id);
  const [adding, setAdding] = useState(false);
  const data = fuel.data;

  return (
    <Card withBorder padding="sm" component="section" aria-label="Fuel">
      <Group justify="space-between" mb={4}>
        <Text fw={600}>Fuel</Text>
        <ActionIcon variant="subtle" aria-label="Add fuel" onClick={() => setAdding(true)}>
          <IconPlus size={18} />
        </ActionIcon>
      </Group>
      {fuel.isError && <Alert color="red">{fuel.error.message}</Alert>}
      {data && data.items.length === 0 && (
        <Text size="sm" c="dimmed">
          Nothing logged. Gels, drinks and food taken during it go here, from your fuel library.
        </Text>
      )}
      {data && data.items.length > 0 && (
        <Stack gap={4}>
          {data.items.map((item) => (
            <Group key={item.id} justify="space-between" wrap="nowrap" gap="xs">
              <Text size="sm" style={{ minWidth: 0 }}>
                <Text span c="dimmed" size="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {item.minute != null ? `${formatMinute(item.minute)} · ` : ""}
                </Text>
                {item.servings !== 1 ? `${item.servings} × ` : ""}
                {item.name}
                <Text span c="dimmed" size="sm">
                  {item.carbs_g ? ` · ${Math.round(item.carbs_g)} g carbs` : ""}
                </Text>
              </Text>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`Remove ${item.name}`}
                loading={remove.isPending && remove.variables === item.id}
                onClick={() => remove.mutate(item.id)}
              >
                <IconX size={14} />
              </ActionIcon>
            </Group>
          ))}
          <Text size="sm" mt={4}>
            {[
              amount(data.totals.carbs_g, "g carbs") &&
                `${amount(data.totals.carbs_g, "g carbs")}${data.carbs_g_per_hour ? ` (${data.carbs_g_per_hour} g an hour)` : ""}`,
              amount(data.totals.sodium_mg, "mg sodium") &&
                `${amount(data.totals.sodium_mg, "mg sodium")}${data.sodium_mg_per_hour ? ` (${data.sodium_mg_per_hour} mg an hour)` : ""}`,
              amount(data.totals.caffeine_mg, "mg caffeine"),
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Stack>
      )}
      <Modal opened={adding} onClose={() => setAdding(false)} title="Add fuel">
        {adding && <AddFuel activityId={activity.id} onDone={() => setAdding(false)} />}
      </Modal>
    </Card>
  );
}
