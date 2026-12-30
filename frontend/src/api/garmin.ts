import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
  api,
  unwrap,
  type GarminItem,
  type GarminLogin,
  type GarminSettings,
  type GarminStatus,
} from "./client";

const garminKey = ["garmin"] as const;

/**
 * The Garmin Connect link. While a sync runs it's checked every few seconds, and when the sync
 * ends everything else is refreshed (new activities, readings, gear distances…).
 */
export function useGarmin() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: garminKey,
    queryFn: () => unwrap(api.GET("/api/v1/connections/garmin")),
    refetchInterval: (current) => (current.state.data?.syncing ? 2500 : false),
  });
  const syncing = query.data?.syncing ?? false;
  const wasSyncing = useRef(syncing);
  useEffect(() => {
    if (wasSyncing.current && !syncing) {
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== garminKey[0] });
    }
    wasSyncing.current = syncing;
  }, [syncing, queryClient]);
  return query;
}

/** Every change answers with the new status, which replaces the cached one. */
function useGarminChange<T>(change: (input: T) => Promise<GarminStatus>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: (status) => queryClient.setQueryData(garminKey, status),
  });
}

export const useGarminLogin = () =>
  useGarminChange((body: GarminLogin) =>
    unwrap(api.POST("/api/v1/connections/garmin/login", { body })),
  );

export const useGarminCode = () =>
  useGarminChange((code: string) =>
    unwrap(api.POST("/api/v1/connections/garmin/code", { body: { code } })),
  );

export const useGarminSync = () =>
  useGarminChange(() => unwrap(api.POST("/api/v1/connections/garmin/sync")));

export const useUpdateGarmin = () =>
  useGarminChange((body: GarminSettings) =>
    unwrap(api.PATCH("/api/v1/connections/garmin", { body })),
  );

export function useUnlinkGarmin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/connections/garmin")),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: garminKey }),
  });
}

/** Remove what was already brought in of items that are left out, one after another. */
export function useForgetGarminItems() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (items: GarminItem[]) => {
      let status: GarminStatus | undefined;
      for (const item of items) {
        status = await unwrap(
          api.DELETE("/api/v1/connections/garmin/fetched/{item}", { params: { path: { item } } }),
        );
      }
      return status;
    },
    onSuccess: (status) => {
      if (status) queryClient.setQueryData(garminKey, status);
      // Readings, charts and insights change with them.
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== garminKey[0] });
    },
  });
}
