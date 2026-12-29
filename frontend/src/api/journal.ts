import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap, type JournalEntryInput, type JournalEntryUpdate } from "./client";

const journalKey = ["journal"] as const;

/** Journal entries, the newest first. */
export function useJournal() {
  return useQuery({
    queryKey: journalKey,
    queryFn: () => unwrap(api.GET("/api/v1/journal")),
  });
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: journalKey });
}

export function useCreateJournalEntry() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (body: JournalEntryInput) => unwrap(api.POST("/api/v1/journal", { body })),
    onSuccess,
  });
}

export function useUpdateJournalEntry() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: JournalEntryUpdate }) =>
      unwrap(api.PATCH("/api/v1/journal/{entry_id}", { params: { path: { entry_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteJournalEntry() {
  const onSuccess = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/journal/{entry_id}", { params: { path: { entry_id: id } } })),
    onSuccess,
  });
}
