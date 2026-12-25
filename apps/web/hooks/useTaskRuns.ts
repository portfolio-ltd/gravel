"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiFetch } from "@/lib/api"
import { runsPollInterval } from "@/lib/taskLive"
import type { TaskRun, TaskComment } from "@/types"

/**
 * A task's runs, newest first. Re-read every few seconds while one is queued or
 * being worked on, so an open task panel moves even if a socket message is missed.
 */
export function useTaskRuns(taskId: string) {
  return useQuery<TaskRun[]>({
    queryKey: ["task-runs", taskId],
    queryFn: () => apiFetch(`/api/tasks/${taskId}/runs`),
    enabled: !!taskId,
    refetchInterval: (query) => runsPollInterval(query.state.data),
  })
}

export function useRetryTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (taskId: string) =>
      apiFetch(`/api/tasks/${taskId}/retry`, { method: "POST" }),
    onSuccess: (_, taskId) => {
      // A restart queues a new first run and takes the task off Attention
      qc.invalidateQueries({ queryKey: ["task-runs", taskId] })
      for (const key of ["project", "tasks", "board", "attention-tasks", "running", "metrics"]) {
        qc.invalidateQueries({ queryKey: [key] })
      }
    },
  })
}

export function useTaskComments(taskId: string) {
  return useQuery<TaskComment[]>({
    queryKey: ["comments", taskId],
    queryFn: () => apiFetch(`/api/tasks/${taskId}/comments`),
    enabled: !!taskId,
  })
}

export function useAddComment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, body, taskRunId }: { taskId: string; body: string; taskRunId?: string }) =>
      apiFetch<TaskComment>(`/api/tasks/${taskId}/comments`, {
        method: "POST",
        body: JSON.stringify({ body, task_run_id: taskRunId }),
      }),
    onSuccess: (_, { taskId }) => qc.invalidateQueries({ queryKey: ["comments", taskId] }),
  })
}

export function useDeleteComment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, commentId }: { taskId: string; commentId: string }) =>
      apiFetch(`/api/tasks/${taskId}/comments/${commentId}`, { method: "DELETE" }),
    onSuccess: (_, { taskId }) => qc.invalidateQueries({ queryKey: ["comments", taskId] }),
  })
}
