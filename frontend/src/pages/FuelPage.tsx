import {
  Alert,
  Badge,
  Button,
  Card,
  Center,
  Chip,
  Container,
  Divider,
  Group,
  Loader,
  Rating,
  ScrollArea,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconBottle, IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import type { FuelProduct } from "../api/client";
import { useFuel } from "../api/fuel";
import { FuelFormModal } from "../components/fuel/FuelFormModal";
import { FUEL_CATEGORIES, fuelFacts, fuelName } from "../lib/fuel";

/** Gels, chews, bars and drinks for long efforts, with what a serving gives you. */
export function FuelPage() {
  const fuel = useFuel();
  const [category, setCategory] = useState<string>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [modal, setModal] = useState<{ opened: boolean; product: FuelProduct | null }>({
    opened: false,
    product: null,
  });
  const all = fuel.data ?? [];
  const shown = all.filter(
    (p) => (showArchived || !p.archived) && (category === "all" || p.category === category),
  );
  const archivedCount = all.filter((p) => p.archived).length;

  return (
    <Container size="sm" p={0}>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Fuel</Title>
          <Button leftSection={<IconPlus size={18} />} onClick={() => setModal({ opened: true, product: null })}>
            Add fuel
          </Button>
        </Group>
        {all.length > 0 && (
          <ScrollArea type="never">
            <Chip.Group value={category} onChange={(value) => setCategory(value as string)}>
              <Group gap="xs" wrap="nowrap">
                <Chip value="all" size="sm">
                  All
                </Chip>
                {FUEL_CATEGORIES.filter((c) => all.some((p) => p.category === c.value)).map((c) => (
                  <Chip key={c.value} value={c.value} size="sm">
                    {c.label}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </ScrollArea>
        )}
        {fuel.isPending && (
          <Center py="xl">
            <Loader />
          </Center>
        )}
        {fuel.isError && <Alert color="red">{fuel.error.message}</Alert>}
        {fuel.isSuccess && all.length === 0 && (
          <Stack align="center" gap="xs" py="xl">
            <IconBottle size={32} stroke={1.5} />
            <Text c="dimmed" ta="center">
              Keep track of the gels, chews and drinks you try on long runs: what a serving gives
              you, and whether you'd buy them again.
            </Text>
          </Stack>
        )}
        {shown.length > 0 && (
          <Card withBorder padding="sm">
            {shown.map((product, index) => {
              const facts = fuelFacts(product);
              return (
                <div key={product.id}>
                  {index > 0 && <Divider />}
                  <UnstyledButton
                    display="block"
                    w="100%"
                    py={8}
                    onClick={() => setModal({ opened: true, product })}
                  >
                    <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
                      <Stack gap={2} style={{ minWidth: 0 }}>
                        <Text fw={500} c={product.archived ? "dimmed" : undefined}>
                          {fuelName(product)}
                        </Text>
                        {(facts || product.serving) && (
                          <Text size="xs" c="dimmed">
                            {[product.serving && `Per ${product.serving}`, facts].filter(Boolean).join(": ")}
                          </Text>
                        )}
                        {product.rating !== null && (
                          <Rating value={product.rating} readOnly size="xs" aria-label={`Rated ${product.rating} of 5`} />
                        )}
                      </Stack>
                      {product.buy_again !== null && (
                        <Badge variant="light" color={product.buy_again ? "green" : "gray"} style={{ flexShrink: 0 }}>
                          {product.buy_again ? "Buy again" : "Not again"}
                        </Badge>
                      )}
                    </Group>
                  </UnstyledButton>
                </div>
              );
            })}
          </Card>
        )}
        {archivedCount > 0 && (
          <Button variant="subtle" onClick={() => setShowArchived((s) => !s)}>
            {showArchived ? "Hide archived" : `Show archived (${archivedCount})`}
          </Button>
        )}
      </Stack>
      <FuelFormModal
        opened={modal.opened}
        product={modal.product}
        onClose={() => setModal((m) => ({ ...m, opened: false }))}
      />
    </Container>
  );
}
