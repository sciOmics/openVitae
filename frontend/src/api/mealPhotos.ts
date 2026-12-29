import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, unwrap } from "./client";
import type { components } from "./schema";

export type MealPhoto = components["schemas"]["MealPhotoOut"];
type Meal = MealPhoto["meal"];

const key = ["meal-photos"] as const;

/** A day's photos, by meal. */
export function useMealPhotos(date: string) {
  return useQuery({
    queryKey: [...key, date],
    queryFn: () => unwrap(api.GET("/api/v1/meal-photos", { params: { query: { start: date } } })),
  });
}

export function photoUrl(photo: Pick<MealPhoto, "id">): string {
  return `/api/v1/meal-photos/${photo.id}/image`;
}

/** Send a photo (already resized, see lib/photos). Needs a connection: photos are too big to
 * keep waiting on the phone. */
export function useAddMealPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ photo, date, meal }: { photo: Blob; date: string; meal: Meal }) => {
      const form = new FormData();
      form.append("photo", photo, "meal.jpg");
      form.append("date", date);
      form.append("meal", meal);
      form.append("id", crypto.randomUUID());
      const response = await fetch("/api/v1/meal-photos", {
        method: "POST",
        body: form,
        headers: { "X-Requested-With": "openvitae" },
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const detail = typeof body?.detail === "string" ? body.detail : response.statusText;
        throw new ApiError(response.status, detail);
      }
      return body as MealPhoto;
    },
    onSuccess: (_, { date }) => queryClient.invalidateQueries({ queryKey: [...key, date] }),
  });
}

export function useMoveMealPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, meal }: { id: string; meal: Meal }) =>
      unwrap(api.PATCH("/api/v1/meal-photos/{photo_id}", { params: { path: { photo_id: id } }, body: { meal } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

export function useDeleteMealPhoto() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/meal-photos/{photo_id}", { params: { path: { photo_id: id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}
