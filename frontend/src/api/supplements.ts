import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { discard, sendOrKeep } from "../lib/outbox";
import { useAuthStatus } from "./auth";
import { api, unwrap, type SupplementInput, type SupplementUpdate } from "./client";

const supplementsKey = ["supplements"] as const;

export function useSupplements() {
  return useQuery({
    queryKey: [...supplementsKey, "list"],
    queryFn: () => unwrap(api.GET("/api/v1/supplements")),
  });
}

/** Active supplements with what was taken on ``date`` (today on this device): the home-screen
 * checklist. Kept per day, so a new day never shows the last one's ticks. */
export function useSupplementDay(date: string) {
  return useQuery({
    queryKey: [...supplementsKey, "day", date],
    queryFn: () => unwrap(api.GET("/api/v1/supplements/day", { params: { query: { date } } })),
  });
}

export function useIntakes(start: string) {
  return useQuery({
    queryKey: [...supplementsKey, "intakes", start],
    queryFn: () =>
      unwrap(api.GET("/api/v1/supplements/intakes", { params: { query: { start, limit: 5000 } } })),
  });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: supplementsKey });
}

export function useCreateSupplement() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (body: SupplementInput) => unwrap(api.POST("/api/v1/supplements", { body })),
    onSuccess,
  });
}

export function useUpdateSupplement() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: SupplementUpdate }) =>
      unwrap(
        api.PATCH("/api/v1/supplements/{supplement_id}", {
          params: { path: { supplement_id: id } },
          body,
        }),
      ),
    onSuccess,
  });
}

export function useDeleteSupplement() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/supplements/{supplement_id}", {
          params: { path: { supplement_id: id } },
        }),
      ),
    onSuccess,
  });
}

type Take = {
  supplementId: string;
  /** The checklist's day. */
  date: string;
  /** "Creatine: 5 g", in the list of changes waiting to be sent. */
  label: string;
};

/** Log taking a supplement now, with its usual dose: sent now, or kept on this device without a
 * connection and sent once there is one. */
export function useTakeSupplement() {
  const onSuccess = useRefresh();
  const userId = useAuthStatus().data?.user?.id ?? "";
  return useMutation({
    networkMode: "always", // the outbox takes care of being offline
    mutationFn: ({ supplementId, date, label }: Take) => {
      const id = crypto.randomUUID();
      return sendOrKeep({
        id,
        userId,
        method: "POST",
        path: "/api/v1/supplements/intakes",
        body: {
          id,
          supplement_id: supplementId,
          date,
          time: new Date().toTimeString().slice(0, 8),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        kind: "intake",
        label,
        date,
        ref: supplementId,
        refresh: [[...supplementsKey]],
      });
    },
    onSuccess: ({ kept }) => (kept ? undefined : onSuccess()),
  });
}

/** Undo an intake. One still waiting to be sent is simply forgotten; otherwise the undo is
 * sent now, or kept without a connection. */
export function useUndoIntake() {
  const onSuccess = useRefresh();
  const userId = useAuthStatus().data?.user?.id ?? "";
  return useMutation({
    networkMode: "always", // the outbox takes care of being offline
    mutationFn: async ({ intakeId, date, label }: { intakeId: string; date: string; label: string }) => {
      if (discard(intakeId)) return { kept: false };
      return sendOrKeep({
        id: `${intakeId}:undo`,
        userId,
        method: "DELETE",
        path: `/api/v1/supplements/intakes/${intakeId}`,
        kind: "intake-undo",
        label: `Undo ${label}`,
        date,
        ref: intakeId,
        refresh: [[...supplementsKey]],
      });
    },
    onSuccess: ({ kept }) => (kept ? undefined : onSuccess()),
  });
}

/** One of your supplements with this barcode, or else what Open Food Facts knows, to confirm. */
export function useSupplementBarcode() {
  return useMutation({
    mutationFn: (barcode: string) =>
      unwrap(api.GET("/api/v1/supplements/barcode/{barcode}", { params: { path: { barcode } } })),
  });
}
