import { Box, Group, Text } from "@mantine/core";
import { useMemo } from "react";
import { useChartTheme } from "../../hooks/useChartTheme";
import { routePath, type Columns } from "../../lib/streams";

const WIDTH = 600;
const HEIGHT = 340;

/**
 * The route as a line, north up, with no map tiles underneath: drawing it here means your
 * positions never go to a map service.
 */
export function RouteMap({ columns }: { columns: Columns }) {
  const theme = useChartTheme();
  const path = useMemo(() => routePath(columns, WIDTH, HEIGHT, 16), [columns]);
  if (!path) return null;
  return (
    <Box>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label="Route, north up"
        style={{ display: "block", width: "100%", height: "auto" }}
      >
        <path
          d={path.d}
          fill="none"
          stroke={theme.accent}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle
          cx={path.start[0]}
          cy={path.start[1]}
          r={9}
          fill={theme.surface}
          stroke={theme.accent}
          strokeWidth={3}
          vectorEffect="non-scaling-stroke"
        >
          <title>Start</title>
        </circle>
        <circle cx={path.end[0]} cy={path.end[1]} r={7} fill={theme.textPrimary}>
          <title>Finish</title>
        </circle>
      </svg>
      <Group gap="md" mt={4}>
        <Group gap={6}>
          <Box
            w={10}
            h={10}
            style={{ borderRadius: "50%", border: `2px solid ${theme.accent}` }}
          />
          <Text size="xs" c="dimmed">
            Start
          </Text>
        </Group>
        <Group gap={6}>
          <Box w={10} h={10} style={{ borderRadius: "50%", background: theme.textPrimary }} />
          <Text size="xs" c="dimmed">
            Finish
          </Text>
        </Group>
      </Group>
    </Box>
  );
}
