import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  api,
  unwrap,
  type ActivityTypeInput,
  type ActivityTypeUpdate,
  type MetricInput,
  type MetricUpdate,
} from "./client";

/** Your own activity types and metrics; the lists themselves come from useActivityTypes and useMetrics. */
function useRefresh(key: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [key] });
}

export function useCreateActivityType() {
  const onSuccess = useRefresh("activity-types");
  return useMutation({
    mutationFn: (body: ActivityTypeInput) => unwrap(api.POST("/api/v1/activity-types", { body })),
    onSuccess,
  });
}

export function useUpdateActivityType() {
  const onSuccess = useRefresh("activity-types");
  return useMutation({
    mutationFn: ({ key, body }: { key: string; body: ActivityTypeUpdate }) =>
      unwrap(api.PATCH("/api/v1/activity-types/{key}", { params: { path: { key } }, body })),
    onSuccess,
  });
}

export function useDeleteActivityType() {
  const onSuccess = useRefresh("activity-types");
  return useMutation({
    mutationFn: (key: string) =>
      unwrap(api.DELETE("/api/v1/activity-types/{key}", { params: { path: { key } } })),
    onSuccess,
  });
}

export function useCreateMetric() {
  const onSuccess = useRefresh("metrics");
  return useMutation({
    mutationFn: (body: MetricInput) => unwrap(api.POST("/api/v1/metrics", { body })),
    onSuccess,
  });
}

export function useUpdateMetric() {
  const onSuccess = useRefresh("metrics");
  return useMutation({
    mutationFn: ({ key, body }: { key: string; body: MetricUpdate }) =>
      unwrap(api.PATCH("/api/v1/metrics/{key}", { params: { path: { key } }, body })),
    onSuccess,
  });
}

export function useDeleteMetric() {
  const onSuccess = useRefresh("metrics");
  return useMutation({
    mutationFn: (key: string) =>
      unwrap(api.DELETE("/api/v1/metrics/{key}", { params: { path: { key } } })),
    onSuccess,
  });
}
