import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type FuelInput, type FuelUpdate } from "./client";

const fuelKey = ["fuel"] as const;

export function useFuel() {
  return useQuery({
    queryKey: fuelKey,
    queryFn: () => unwrap(api.GET("/api/v1/fuel")),
  });
}

function useRefreshFuel() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: fuelKey });
}

export function useCreateFuel() {
  const onSuccess = useRefreshFuel();
  return useMutation({
    mutationFn: (body: FuelInput) => unwrap(api.POST("/api/v1/fuel", { body })),
    onSuccess,
  });
}

export function useUpdateFuel() {
  const onSuccess = useRefreshFuel();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: FuelUpdate }) =>
      unwrap(api.PATCH("/api/v1/fuel/{product_id}", { params: { path: { product_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteFuel() {
  const onSuccess = useRefreshFuel();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/fuel/{product_id}", { params: { path: { product_id: id } } })),
    onSuccess,
  });
}
