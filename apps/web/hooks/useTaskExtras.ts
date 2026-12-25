"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { apiFetch } from "@/lib/api"
import type { TaskRun } from "@/types"

function useInvalidateGates() {
  const qc = useQueryClient()
  return (taskId?: string) => {
    qc.invalidateQueries({ queryKey: ["attention-tasks"] })
    qc.invalidateQueries({ queryKey: ["board"] })
    qc.invalidateQueries({ queryKey: ["metrics"] })
    qc.invalidateQueries({ queryKey: ["running"] })
    qc.invalidateQueries({ queryKey: ["project"] })
    if (taskId) {
      qc.invalidateQueries({ queryKey: ["task-runs", taskId] })
      qc.invalidateQueries({ queryKey: ["comments", taskId] })
      qc.invalidateQueries({ queryKey: ["task-questions", taskId] })
    }
  }
}

/** Approve a gated run. 409 means something (e.g. open questions) still blocks it. */
export function useApproveGate() {
  const invalidate = useInvalidateGates()
  return useMutation({
    mutationFn: ({ runId, note }: { runId: string; taskId?: string; note?: string }) =>
      apiFetch<TaskRun>(`/api/task-runs/${runId}/approve`, { method: "POST", body: JSON.stringify({ note }) }),
    onSuccess: (_, { taskId }) => invalidate(taskId),
  })
}

/**
 * Reject a gated run. rework=true ("request changes") sends the task back for
 * another pass with the note as feedback; rework=false stops it at pending.
 */
export function useRejectGate() {
  const invalidate = useInvalidateGates()
  return useMutation({
    mutationFn: ({ runId, note, rework }: { runId: string; taskId?: string; note?: string; rework: boolean }) =>
      apiFetch<TaskRun>(`/api/task-runs/${runId}/reject`, {
        method: "POST",
        body: JSON.stringify({ note: note || undefined, rework }),
      }),
    onSuccess: (_, { taskId }) => invalidate(taskId),
  })
}
