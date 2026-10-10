import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import { api, unwrap, type ChartInput, type ChartSeries, type ChartUpdate } from "./client";

const chartsKey = ["charts"] as const;

// Outside the hook, so the combined result only changes when a query's result does.
function combine(results: UseQueryResult<ChartSeries>[]) {
  return {
    data: results.map((r) => r.data),
    error: results.find((r) => r.error)?.error ?? null,
    pending: results.some((r) => r.isPending),
    placeholder: results.some((r) => r.isPlaceholderData),
  };
}

/** One query per series, run side by side; earlier data stays up while a new range loads. */
export function useChartSeries(series: string[], range: { start: string; end: string }, bucket: string) {
  return useQueries({
    combine,
    queries: series.map((key) => ({
      queryKey: [...chartsKey, "series", key, range, bucket],
      queryFn: () =>
        unwrap(
          api.GET("/api/v1/charts/series", {
            params: { query: { series: key, ...range, bucket: bucket as "day" | "week" | "month" } },
          }),
        ),
      placeholderData: keepPreviousData,
    })),
  });
}

export function useSavedCharts() {
  return useQuery({
    queryKey: [...chartsKey, "saved"],
    queryFn: () => unwrap(api.GET("/api/v1/charts")),
  });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [...chartsKey, "saved"] });
}

export function useCreateChart() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (body: ChartInput) => unwrap(api.POST("/api/v1/charts", { body })),
    onSuccess,
  });
}

export function useUpdateChart() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ChartUpdate }) =>
      unwrap(api.PATCH("/api/v1/charts/{chart_id}", { params: { path: { chart_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteChart() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/charts/{chart_id}", { params: { path: { chart_id: id } } })),
    onSuccess,
  });
}
