import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, type UploadResult } from "./client";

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

export function useUploadRecordings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: uploadRecordings,
    // New activities change lists, gear distances, plans and goals.
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
