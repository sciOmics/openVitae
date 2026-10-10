import {
  Alert,
  Button,
  Group,
  Modal,
  MultiSelect,
  NumberInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import type { Race } from "../../api/client";
import { useFuel } from "../../api/fuel";
import { useUpdateRace } from "../../api/planning";
import { formatMinute, fuelName } from "../../lib/fuel";
import { parseRaceTime, planFueling, type PlanProduct } from "../../lib/fuelPlan";

function clock(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Plan race-day fueling from the fuel library: the schedule updates as you change it. */
export function FuelPlanModal({ race, onClose }: { race: Race | null; onClose: () => void }) {
  return (
    <Modal opened={race !== null} onClose={onClose} title={race ? `Fueling for ${race.name}` : ""} size="lg">
      {race && <Planner key={race.id} race={race} onDone={onClose} />}
    </Modal>
  );
}

function Planner({ race, onDone }: { race: Race; onDone: () => void }) {
  const library = useFuel();
  const update = useUpdateRace();
  const saved = race.fuel_plan;
  const [products, setProducts] = useState<string[]>(saved?.products ?? []);
  const [rate, setRate] = useState<number | string>(saved?.carbs_per_hour ?? 60);
  const [first, setFirst] = useState<number | string>(saved?.first_minute ?? 30);
  const [cap, setCap] = useState<number | string>(saved?.caffeine_cap_mg ?? "");
  const expectedSeconds = saved?.expected_s ?? race.goal_time_s;
  const [time, setTime] = useState(expectedSeconds ? clock(expectedSeconds) : "");
  const seconds = parseRaceTime(time);

  const usable = (library.data ?? []).filter((p) => !p.archived && (p.carbs_g ?? 0) > 0);
  const byId = new Map(usable.map((p) => [p.id, p]));
  const chosen: PlanProduct[] = products
    .map((id) => byId.get(id))
    .filter((p) => p !== undefined)
    .map((p) => ({ id: p.id, name: fuelName(p), carbs_g: p.carbs_g, sodium_mg: p.sodium_mg, caffeine_mg: p.caffeine_mg }));
  const plan =
    seconds && chosen.length
      ? planFueling({
          products: chosen,
          carbsPerHour: Number(rate) || 0,
          firstMinute: Number(first) || 0,
          caffeineCapMg: cap === "" ? null : Number(cap),
          minutes: seconds / 60,
        })
      : null;

  function save(remove = false) {
    update.mutate(
      {
        id: race.id,
        body: {
          fuel_plan: remove
            ? null
            : {
                products,
                carbs_per_hour: Number(rate),
                first_minute: Number(first),
                caffeine_cap_mg: cap === "" ? null : Number(cap),
                // Kept only when it differs from the goal time.
                expected_s: seconds && seconds !== race.goal_time_s ? seconds : null,
              },
        },
      },
      { onSuccess: onDone },
    );
  }

  return (
    <Stack>
      {update.error && <Alert color="red">{update.error.message}</Alert>}
      {usable.length === 0 ? (
        <Text size="sm" c="dimmed">
          Add gels, chews or drink mixes with their carbs to the fuel library (More → Fuel) to plan
          with them.
        </Text>
      ) : (
        <MultiSelect
          label="Products"
          description="Taken in turn, in this order"
          data={usable.map((p) => ({ value: p.id, label: `${fuelName(p)} · ${p.carbs_g} g` }))}
          value={products}
          onChange={setProducts}
          searchable
        />
      )}
      <SimpleGrid cols={2} spacing="xs">
        <TextInput
          label="Expected time"
          description="h:mm"
          placeholder="4:30"
          value={time}
          onChange={(e) => setTime(e.currentTarget.value)}
          error={time.trim() && seconds === null ? "Like 4:30" : null}
        />
        <NumberInput label="Carbs an hour" suffix=" g" min={20} max={150} step={5} value={rate} onChange={setRate} />
        <NumberInput label="First at" suffix=" min" min={0} max={180} step={5} value={first} onChange={setFirst} />
        <NumberInput
          label="Caffeine at most"
          suffix=" mg"
          min={0}
          max={1000}
          step={25}
          placeholder="No limit"
          value={cap}
          onChange={setCap}
        />
      </SimpleGrid>
      {plan && plan.stops.length > 0 && (
        <Stack gap={2}>
          {plan.stops.map((stop, i) => (
            <Text key={i} size="sm" style={{ fontVariantNumeric: "tabular-nums" }}>
              <Text span c="dimmed" size="sm">
                {formatMinute(stop.minute)} ·{" "}
              </Text>
              {stop.product.name}
            </Text>
          ))}
          <Text size="sm" mt={4} fw={500}>
            {plan.stops.length} servings: {Math.round(plan.carbs)} g carbs ({plan.carbsPerHour} g an hour)
            {plan.sodium > 0 && ` · ${Math.round(plan.sodium)} mg sodium (${plan.sodiumPerHour} mg an hour)`}
            {plan.caffeine > 0 && ` · ${Math.round(plan.caffeine)} mg caffeine`}
          </Text>
        </Stack>
      )}
      {plan && plan.stops.length === 0 && (
        <Text size="sm" c="dimmed">
          Nothing fits: check the expected time, the first minute and the caffeine limit.
        </Text>
      )}
      <Text size="xs" c="dimmed">
        Many runners aim for 60–90 g of carbs an hour in long races; practise the plan in training
        first. The schedule follows your products as they are in the library.
      </Text>
      <Group>
        <Button onClick={() => save()} loading={update.isPending} disabled={!products.length || !plan?.stops.length}>
          Save plan
        </Button>
        {saved && (
          <Button variant="subtle" color="red" onClick={() => save(true)} disabled={update.isPending}>
            Remove plan
          </Button>
        )}
      </Group>
    </Stack>
  );
}
