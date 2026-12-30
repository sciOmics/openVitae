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

/** One week against the four before it; ``start`` is any day of the week. */
export function useWeekReport(start: string) {
  return useQuery({
    queryKey: ["activities", "measurements", "insights", "week", start],
    queryFn: () => unwrap(api.GET("/api/v1/insights/week", { params: { query: { start } } })),
    placeholderData: keepPreviousData,
  });
}

/** What came before a symptom: training, shoes and terrain in the two weeks before it. */
export function useSymptomContext(id: string) {
  return useQuery({
    queryKey: ["symptoms", "context", id],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/insights/symptoms/{symptom_id}", { params: { path: { symptom_id: id } } }),
      ),
  });
}

/** Sets per week by kind of exercise, consistency and new bests: the last 12 weeks, or ``range``. */
export function useStrengthTrends(range?: { start: string; end: string }) {
  return useQuery({
    queryKey: range ? ["activities", "insights", "strength", range] : ["activities", "insights", "strength"],
    queryFn: () => unwrap(api.GET("/api/v1/insights/strength", { params: { query: range ?? {} } })),
  });
}

export function useRunningInsights(range: DateRange) {
  return useQuery({
    queryKey: ["activities", "insights", "running", range],
    queryFn: () => unwrap(api.GET("/api/v1/insights/running", { params: { query: range } })),
    placeholderData: keepPreviousData,
  });
}

// Rank milestones change it too, so their mutations refresh this key.
export const martialArtsKey = ["activities", "insights", "martial-arts"] as const;

/** Mat time per week and per discipline, and the training since each current rank. */
export function useMartialArts(range: DateRange) {
  return useQuery({
    queryKey: [...martialArtsKey, range],
    queryFn: () => unwrap(api.GET("/api/v1/insights/martial-arts", { params: { query: range } })),
    placeholderData: keepPreviousData,
  });
}

/** Aerobic efficiency and decoupling of one activity. */
export function useActivityAnalysis(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ["activities", "analysis", id],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/insights/activities/{activity_id}", {
          params: { path: { activity_id: id } },
        }),
      ),
    enabled,
  });
}

export function useRecovery(range: DateRange) {
  return useQuery({
    queryKey: ["measurements", "insights", "recovery", range],
    queryFn: () => unwrap(api.GET("/api/v1/insights/recovery", { params: { query: range } })),
    placeholderData: keepPreviousData,
  });
}

// Under the planned workouts' key, so taking its suggestion refreshes it.
export function useReadiness() {
  return useQuery({
    queryKey: ["planned-workouts", "readiness"],
    queryFn: () => unwrap(api.GET("/api/v1/insights/readiness")),
  });
}

// Under activities, so a Garmin sync (which brings activities) refreshes it too.
export function useGarminInsights() {
  return useQuery({
    queryKey: ["activities", "insights", "garmin"],
    queryFn: () => unwrap(api.GET("/api/v1/insights/garmin")),
  });
}
