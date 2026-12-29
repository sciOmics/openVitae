import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  unwrap,
  type GoalInput,
  type GoalUpdate,
  type MilestoneInput,
  type MilestoneUpdate,
} from "./client";
import { martialArtsKey } from "./insights";

// Progress is derived from activities, workouts, measurements and races, so goals are
// refetched whenever they're shown rather than invalidated by every change to those.
const goalsKey = ["goals"] as const;
const milestonesKey = ["milestones"] as const;

function useRefresh(...keys: readonly (readonly string[])[]) {
  const queryClient = useQueryClient();
  return () => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

export function useGoals() {
  return useQuery({
    queryKey: goalsKey,
    queryFn: () => unwrap(api.GET("/api/v1/goals")),
    staleTime: 0,
    refetchOnMount: "always",
  });
}

export function useCreateGoal() {
  const onSuccess = useRefresh(goalsKey);
  return useMutation({
    mutationFn: (body: GoalInput) => unwrap(api.POST("/api/v1/goals", { body })),
    onSuccess,
  });
}

export function useUpdateGoal() {
  const onSuccess = useRefresh(goalsKey);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: GoalUpdate }) =>
      unwrap(api.PATCH("/api/v1/goals/{goal_id}", { params: { path: { goal_id: id } }, body })),
    onSuccess,
  });
}

export function useDeleteGoal() {
  const onSuccess = useRefresh(goalsKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE("/api/v1/goals/{goal_id}", { params: { path: { goal_id: id } } })),
    onSuccess,
  });
}

export function useMilestones() {
  return useQuery({
    queryKey: milestonesKey,
    queryFn: () => unwrap(api.GET("/api/v1/milestones")),
    refetchOnMount: "always",
  });
}

export function useCreateMilestone() {
  const onSuccess = useRefresh(milestonesKey, martialArtsKey);
  return useMutation({
    mutationFn: (body: MilestoneInput) => unwrap(api.POST("/api/v1/milestones", { body })),
    onSuccess,
  });
}

export function useUpdateMilestone() {
  const onSuccess = useRefresh(milestonesKey, martialArtsKey);
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: MilestoneUpdate }) =>
      unwrap(
        api.PATCH("/api/v1/milestones/{milestone_id}", {
          params: { path: { milestone_id: id } },
          body,
        }),
      ),
    onSuccess,
  });
}

export function useDeleteMilestone() {
  const onSuccess = useRefresh(milestonesKey, martialArtsKey);
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(
        api.DELETE("/api/v1/milestones/{milestone_id}", { params: { path: { milestone_id: id } } }),
      ),
    onSuccess,
  });
}
