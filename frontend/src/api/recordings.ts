import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, unwrap, type UploadResult } from "./client";

// Under the activities key, so changing or deleting an activity refreshes them too.
const recordingKey = (id: string, what: string) => ["activities", what, id] as const;
// Enough samples for splits and zones to be accurate to a second or two on long runs.
const STREAM_POINTS = 4000;

export function useActivityStream(id: string, enabled = true) {
  return useQuery({
    queryKey: recordingKey(id, "stream"),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/activities/{activity_id}/stream", {
          params: { path: { activity_id: id }, query: { max_points: STREAM_POINTS } },
        }),
      ),
    enabled,
  });
}

export function useBestEfforts(id: string, enabled = true) {
  return useQuery({
    queryKey: recordingKey(id, "best-efforts"),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/activities/{activity_id}/best-efforts", {
          params: { path: { activity_id: id } },
        }),
      ),
    enabled,
  });
}

export function useRecords() {
  return useQuery({
    queryKey: ["activities", "records"],
    queryFn: () => unwrap(api.GET("/api/v1/records")),
  });
}

export function useActivityLaps(id: string) {
  return useQuery({
    queryKey: recordingKey(id, "laps"),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/activities/{activity_id}/laps", { params: { path: { activity_id: id } } }),
      ),
  });
}

export function useActivityFiles(id: string) {
  return useQuery({
    queryKey: recordingKey(id, "files"),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/activities/{activity_id}/files", { params: { path: { activity_id: id } } }),
      ),
  });
}

/** Send recordings (FIT, GPX or TCX files, or .zip and .gz files of them) to be imported. */
async function uploadRecordings(files: File[]): Promise<UploadResult> {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const response = await fetch("/api/v1/activity-files", {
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
  return body as UploadResult;
}

/** Undo a match: the recording becomes its own activity again. */
export function useSeparateRecording() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fileId: string) =>
      unwrap(
        api.POST("/api/v1/activity-files/{file_id}/separate", {
          params: { path: { file_id: fileId } },
        }),
      ),
    // Not awaited: the refresh removes the file from this activity, which unmounts whatever
    // asked for the separation, and its own onSuccess (a notification) would then not run.
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}

export function useUploadRecordings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: uploadRecordings,
    // New activities change lists, gear distances, plans and goals.
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
