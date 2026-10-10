import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./client";

export type DateRange = { start: string; end: string };

// Under the activities and measurements keys, so new sessions or readings refresh them.
export function useTrainingLoad(range: DateRange) {
  return useQuery({
    queryKey: ["activities", "insights", "load", range],
    queryFn: () => unwrap(api.GET("/api/v1/insights/load", { params: { query: range } })),
    placeholderData: keepPreviousData,
  });
}

export function useRecovery(range: DateRange) {
  return useQuery({
    queryKey: ["measurements", "insights", "recovery", range],
    queryFn: () => unwrap(api.GET("/api/v1/insights/recovery", { params: { query: range } })),
    placeholderData: keepPreviousData,
  });
}
