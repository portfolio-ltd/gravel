"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { apiFetch } from "@/lib/api"
import { invalidateTaskLists } from "@/hooks/useTasks"

/** "Run engineers": start every task of the project that can start. */
export function useRunAgent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (projectId: string) =>
      apiFetch(`/api/agent/run/${projectId}`, { method: "POST" }),
    onSuccess: (_: unknown, projectId: string) => invalidateTaskLists(qc, projectId),
  })
}
