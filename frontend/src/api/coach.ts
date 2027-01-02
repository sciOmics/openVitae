import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  api,
  unwrap,
  type CoachMessage,
  type CoachSettingsInput,
  type FoodInput,
  type MealEstimate,
  type SupplementInput,
} from "./client";

const settingsKey = ["coach", "settings"] as const;
const messagesKey = ["coach", "messages"] as const;

export function useCoachSettings() {
  return useQuery({
    queryKey: settingsKey,
    queryFn: () => unwrap(api.GET("/api/v1/coach/settings")),
  });
}

export function useSaveCoachSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CoachSettingsInput) => unwrap(api.PUT("/api/v1/coach/settings", { body })),
    onSuccess: (saved) => queryClient.setQueryData(settingsKey, saved),
  });
}

export function useRemoveCoachSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/coach/settings")),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKey }),
  });
}

/** Asks the model to say it's ready; nothing from the log is sent. */
export function useTestCoach() {
  return useMutation({ mutationFn: () => unwrap(api.POST("/api/v1/coach/test")) });
}

export function useCoachMessages() {
  return useQuery({
    queryKey: messagesKey,
    queryFn: () => unwrap(api.GET("/api/v1/coach/messages")),
  });
}

/** The question and answer join the conversation together, once answered. */
function useJoin() {
  const queryClient = useQueryClient();
  return ({ question, answer }: { question?: CoachMessage | null; answer?: CoachMessage | null }) => {
    if (question && answer) {
      queryClient.setQueryData<CoachMessage[]>(messagesKey, (old) => [...(old ?? []), question, answer]);
    }
  };
}

/** Ask the coach: an answer, or ``pending`` when it wants to look at a kind it asks about. */
export function useAskCoach() {
  const join = useJoin();
  return useMutation({
    mutationFn: (text: string) => unwrap(api.POST("/api/v1/coach/messages", { body: { text } })),
    onSuccess: join,
  });
}

/** Whether the coach may look at what it asked for: this once, always, or not. */
export function useChooseCoach() {
  const join = useJoin();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, choice }: { id: string; choice: "once" | "always" | "deny" }) =>
      unwrap(api.POST("/api/v1/coach/pending/{pending_id}", { params: { path: { pending_id: id } }, body: { choice } })),
    onSuccess: (result, { choice }) => {
      join(result);
      if (choice === "always") void queryClient.invalidateQueries({ queryKey: settingsKey });
    },
  });
}

export function useClearCoach() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/coach/messages")),
    onSuccess: () => queryClient.setQueryData<CoachMessage[]>(messagesKey, []),
  });
}

/** The coach's model reads a note into a workout, activities and measurements to confirm:
 * nothing is saved. */
export function useReadNote() {
  return useMutation({
    mutationFn: (body: { text: string; date: string }) =>
      unwrap(api.POST("/api/v1/coach/read-note", { body })),
  });
}

/** The coach drafts planned workouts to choose from: nothing is planned. */
export function useDraftPlan() {
  return useMutation({
    mutationFn: (body: { request: string; start: string; weeks: number }) =>
      unwrap(api.POST("/api/v1/coach/draft-plan", { body })),
  });
}

/** The coach drafts one workout from the exercise library: nothing is saved. */
export function useDraftWorkout() {
  return useMutation({
    mutationFn: (body: { request: string }) =>
      unwrap(api.POST("/api/v1/coach/draft-workout", { body })),
  });
}

/** Send a photo to be read by the coach's model; nothing is saved, and the photo isn't kept. */
async function sendPhoto<T>(path: string, photo: Blob, note?: string): Promise<T> {
  const form = new FormData();
  form.append("photo", photo, "photo.jpg");
  if (note?.trim()) form.append("note", note.trim());
  const response = await fetch(`/api/v1/coach/${path}`, {
    method: "POST",
    body: form,
    // The backend rejects state-changing requests without this header (CSRF protection).
    headers: { "X-Requested-With": "openvitae" },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof body?.detail === "string" ? body.detail : response.statusText;
    throw new ApiError(response.status, detail);
  }
  return body as T;
}

/** A nutrition label read into a new food, to check. */
export function useReadFoodLabel() {
  return useMutation({ mutationFn: (photo: Blob) => sendPhoto<FoodInput>("read-label", photo) });
}

/** A supplement label read into a new supplement, to check. */
export function useReadSupplementLabel() {
  return useMutation({
    mutationFn: (photo: Blob) => sendPhoto<SupplementInput>("read-supplement-label", photo),
  });
}

/** A meal estimated from a photo of it, to check before logging. */
export function useEstimateMeal() {
  return useMutation({
    mutationFn: ({ photo, note }: { photo: Blob; note: string }) =>
      sendPhoto<MealEstimate>("estimate-meal", photo, note),
  });
}
