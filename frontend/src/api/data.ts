import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "./client";
import type { components } from "./schema";

export type ImportResult = components["schemas"]["ImportResult"];

/** Upload an export (.zip) or one of its CSV files. With ``dryRun`` nothing is saved. */
async function uploadImport(file: File, dryRun: boolean): Promise<ImportResult> {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch(`/api/v1/import?dry_run=${dryRun}`, {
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
  return body as ImportResult;
}

export function usePreviewImport() {
  return useMutation({ mutationFn: (file: File) => uploadImport(file, true) });
}

export function useApplyImport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadImport(file, false),
    // Anything on screen may have changed.
    onSuccess: (result) => {
      if (result.applied) return queryClient.invalidateQueries();
    },
  });
}
