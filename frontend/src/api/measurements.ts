import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { todayIso } from "../lib/dates";
import { rememberMetrics } from "../lib/metrics";
import { sendOrKeep } from "../lib/outbox";
import { useAuthStatus } from "./auth";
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

/**
 * Log readings (a weigh-in, a measurement): sent now, or kept on this device without a connection
 * and sent once there is one. ``label`` names them in the list of changes waiting to be sent.
 */
export function useLogMeasurements() {
  const onSuccess = useRefresh();
  const userId = useAuthStatus().data?.user?.id ?? "";
  return useMutation({
    networkMode: "always", // the outbox takes care of being offline
    mutationFn: ({ readings, label }: { readings: MeasurementInput[]; label: string }) => {
      const body = readings.map((reading) => ({ ...reading, id: reading.id ?? crypto.randomUUID() }));
      return sendOrKeep({
        id: body[0].id,
        userId,
        method: "POST",
        path: "/api/v1/measurements",
        body,
        kind: "measurements",
        label,
        date: body[0].date ?? todayIso(),
        refresh: [[...measurementsKey]],
      });
    },
    onSuccess: ({ kept }) => (kept ? undefined : onSuccess()),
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
