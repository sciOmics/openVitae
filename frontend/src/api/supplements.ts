import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type SupplementInput, type SupplementUpdate } from "./client";

const supplementsKey = ["supplements"] as const;

export function useSupplements() {
  return useQuery({
    queryKey: [...supplementsKey, "list"],
    queryFn: () => unwrap(api.GET("/api/v1/supplements")),
  });
}

/** Active supplements with what was taken today: the home-screen checklist. */
export function useSupplementDay() {
  return useQuery({
    queryKey: [...supplementsKey, "day"],
    queryFn: () => unwrap(api.GET("/api/v1/supplements/day")),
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

/** Log taking a supplement now, with its usual dose. */
export function useTakeSupplement() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (supplementId: string) =>
      unwrap(
        api.POST("/api/v1/supplements/intakes", {
          body: {
            id: crypto.randomUUID(),
            supplement_id: supplementId,
            time: new Date().toTimeString().slice(0, 8),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        }),
      ),
    onSuccess,
  });
}

export function useUndoIntake() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (intakeId: string) =>
      unwrap(
        api.DELETE("/api/v1/supplements/intakes/{intake_id}", {
          params: { path: { intake_id: intakeId } },
        }),
      ),
    onSuccess,
  });
}

/** One of your supplements with this barcode, or else what Open Food Facts knows, to confirm. */
export function useSupplementBarcode() {
  return useMutation({
    mutationFn: (barcode: string) =>
      unwrap(api.GET("/api/v1/supplements/barcode/{barcode}", { params: { path: { barcode } } })),
  });
}
