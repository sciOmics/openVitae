import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "./client";
import type { components } from "./schema";

export type ImportResult = components["schemas"]["ImportResult"];

export type SheetPreview = components["schemas"]["SheetPreview"];
/** Which columns hold which measurements; sent as JSON along with the file. */
export type SheetMapping = {
  date_column: number;
  time_column: number | null;
  date_order: SheetPreview["date_order"];
  metrics: SheetPreview["metrics"];
};
export type ActivityField = components["schemas"]["ColumnField"]["field"];
/** Which columns hold which activity fields, and what the type column's values mean. */
export type SheetActivityMapping = {
  date_column: number;
  time_column: number | null;
  date_order: SheetPreview["date_order"];
  fields: SheetPreview["activity_fields"];
  types: Record<string, string>;
};
export type SheetResult = components["schemas"]["SheetResult"];

/** Send a form with a file, and read the JSON answer. */
async function send<T>(url: string, form: FormData): Promise<T> {
  const response = await fetch(url, {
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

/** Upload an export (.zip) or one of its CSV files. With ``dryRun`` nothing is saved. */
function uploadImport(file: File, dryRun: boolean): Promise<ImportResult> {
  const form = new FormData();
  form.append("file", file);
  return send(`/api/v1/import?dry_run=${dryRun}`, form);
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

/** Another app's file: its columns and first rows, with a guess at which hold what. */
export function usePreviewSheet() {
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return send<SheetPreview>("/api/v1/import/sheet", form);
    },
  });
}

type SheetImport =
  | { kind: "measurements"; file: File; mapping: SheetMapping; dryRun: boolean }
  | { kind: "activities"; file: File; mapping: SheetActivityMapping; dryRun: boolean };

/** Readings or activities from the chosen columns; with ``dryRun``, only what would change. */
export function useImportSheet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, file, mapping, dryRun }: SheetImport) => {
      const form = new FormData();
      form.append("file", file);
      form.append("mapping", JSON.stringify(mapping));
      return send<SheetResult>(`/api/v1/import/sheet/${kind}?dry_run=${dryRun}`, form);
    },
    onSuccess: (result) => {
      if (result.applied) return queryClient.invalidateQueries();
    },
  });
}
