import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { rememberMetrics } from "../lib/metrics";
import { api, unwrap, type MeasurementInput, type MeasurementUpdate } from "./client";

const measurementsKey = ["measurements"] as const;

export function useMetrics() {
  return useQuery({
    queryKey: ["metrics"],
    queryFn: async () => {
      const metrics = await unwrap(api.GET("/api/v1/metrics"));
      rememberMetrics(metrics);
      return metrics;
    },
    staleTime: Infinity, // changes only when you edit your own
  });
}

/** Every reading of one metric, oldest first, each with its smoothed trend value. */
export function useMeasurementSeries(metric: string) {
  return useQuery({
    queryKey: [...measurementsKey, "series", metric],
    queryFn: () =>
      unwrap(api.GET("/api/v1/measurements/series", { params: { query: { metric } } })),
    // Keep showing the previous metric while the next one loads, instead of flashing empty.
    placeholderData: keepPreviousData,
  });
}

/** For each metric with readings: the latest, its trend, and the trend's 30-day change. */
export function useMeasurementSummary() {
  return useQuery({
    queryKey: [...measurementsKey, "summary"],
    queryFn: () => unwrap(api.GET("/api/v1/measurements/summary")),
  });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: measurementsKey });
}

export function useCreateMeasurements() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (body: MeasurementInput[]) => unwrap(api.POST("/api/v1/measurements", { body })),
    onSuccess,
  });
}

export function useUpdateMeasurement() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: MeasurementUpdate }) =>
      unwrap(
        api.PATCH("/api/v1/measurements/{measurement_id}", {
          params: { path: { measurement_id: id } },
          body,
        }),
      ),
    onSuccess,
  });
}

export function useDeleteMeasurement() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/measurements/{measurement_id}", {
          params: { path: { measurement_id: id } },
        }),
      ),
    onSuccess,
  });
}
