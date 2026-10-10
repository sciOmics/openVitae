import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type NotificationsInput } from "./client";

const notificationsKey = ["notifications"] as const;

export function useNotifications() {
  return useQuery({
    queryKey: notificationsKey,
    queryFn: () => unwrap(api.GET("/api/v1/notifications")),
  });
}

export function useSaveNotifications() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: NotificationsInput) => unwrap(api.PUT("/api/v1/notifications", { body })),
    onSuccess: (saved) => queryClient.setQueryData(notificationsKey, saved),
  });
}

export function useStopNotifications() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.DELETE("/api/v1/notifications")),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationsKey }),
  });
}

export function useTestNotification() {
  return useMutation({ mutationFn: () => unwrap(api.POST("/api/v1/notifications/test")) });
}
