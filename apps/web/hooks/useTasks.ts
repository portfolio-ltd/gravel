"use client"

import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { apiFetch } from "@/lib/api"
import type { Task, TaskStatus, TaskPriority, TaskType } from "@/types"

/**
 * Every list a task shows up in: the project's tasks, the project itself
 * (counts and progress), the project list, the board, and the Home lists
 * (metrics, attention, running). Called after a task is added, changed or
 * removed so none of them waits for its next poll.
 */
export function invalidateTaskLists(qc: QueryClient, projectId: string) {
  qc.invalidateQueries({ queryKey: ["tasks", projectId] })
  qc.invalidateQueries({ queryKey: ["project", projectId] })
  qc.invalidateQueries({ queryKey: ["projects"] })
  qc.invalidateQueries({ queryKey: ["board"] })
  qc.invalidateQueries({ queryKey: ["metrics"] })
  qc.invalidateQueries({ queryKey: ["attention-tasks"] })
  qc.invalidateQueries({ queryKey: ["running"] })
}

export function useTasks(projectId: string | null) {
  return useQuery<Task[]>({
    queryKey: ["tasks", projectId],
    queryFn: () => apiFetch(`/api/projects/${projectId}/tasks`),
    enabled: !!projectId,
  })
}

export function useCreateTask(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: { title: string; description?: string; priority?: TaskPriority; type?: TaskType }) =>
      apiFetch<Task>(`/api/projects/${projectId}/tasks`, { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => invalidateTaskLists(qc, projectId),
  })
}

export function useUpdateTask(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ taskId, ...data }: {
      taskId: string; title?: string; description?: string; status?: TaskStatus; priority?: TaskPriority; type?: TaskType
      depends_on?: string[]
    }) =>
      apiFetch<Task>(`/api/projects/${projectId}/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify(data) }),
    // A status change moves the project's progress and the workspace counts too
    onSuccess: () => invalidateTaskLists(qc, projectId),
  })
}

export function useDeleteTask(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (taskId: string) => apiFetch(`/api/projects/${projectId}/tasks/${taskId}`, { method: "DELETE" }),
    onSuccess: () => invalidateTaskLists(qc, projectId),
  })
}
