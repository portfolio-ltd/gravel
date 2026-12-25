"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { apiFetch } from "@/lib/api"
import { errorText } from "@/lib/labels"
import type { Workflow, WorkflowCreate, WorkflowLoop, WorkflowLoopCreate, WorkflowStage, WorkflowStageCreate } from "@/types"

export function useWorkflows() {
  return useQuery<Workflow[]>({
    queryKey: ["workflows"],
    queryFn: () => apiFetch("/api/workflows"),
  })
}

export function useWorkflow(id: string | null | undefined) {
  return useQuery<Workflow>({
    queryKey: ["workflows", id],
    queryFn: () => apiFetch(`/api/workflows/${id}`),
    enabled: !!id,
  })
}

function useInvalidateWorkflows() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ["workflows"] })
}

export function useCreateWorkflow() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: (data: WorkflowCreate) =>
      apiFetch<Workflow>("/api/workflows", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: invalidate,
  })
}

export function useUpdateWorkflow() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string; name?: string; description?: string }) =>
      apiFetch<Workflow>(`/api/workflows/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: invalidate,
  })
}

export function useDeleteWorkflow() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/workflows/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  })
}

export function useAddStage() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: ({ workflowId, ...data }: WorkflowStageCreate & { workflowId: string }) =>
      apiFetch<WorkflowStage>(`/api/workflows/${workflowId}/stages`, { method: "POST", body: JSON.stringify(data) }),
    onSuccess: invalidate,
  })
}

export function useUpdateStage() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: ({ workflowId, stageId, ...data }: Partial<WorkflowStageCreate> & { workflowId: string; stageId: string }) =>
      apiFetch<WorkflowStage>(`/api/workflows/${workflowId}/stages/${stageId}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: invalidate,
  })
}

export function useDeleteStage() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: ({ workflowId, stageId }: { workflowId: string; stageId: string }) =>
      apiFetch(`/api/workflows/${workflowId}/stages/${stageId}`, { method: "DELETE" }),
    onSuccess: invalidate,
  })
}

export function useReorderStages() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: ({ workflowId, stages }: { workflowId: string; stages: { id: string; stage_order: number }[] }) =>
      apiFetch<Workflow>(`/api/workflows/${workflowId}/stages/reorder`, { method: "PATCH", body: JSON.stringify({ stages }) }),
    onSuccess: invalidate,
  })
}

export function useCreateWorkflowFromTemplate() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: (data: { template_key: string; name?: string }) =>
      apiFetch<Workflow>("/api/workflows/from-template", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: invalidate,
  })
}

/**
 * "Use template" on a template card: copies the template into a new workflow,
 * says so, and opens it in the editor. `pendingKey` is the template being
 * copied, for the card's spinner. A `name` replaces the template's own name.
 */
export function useStartFromTemplate() {
  const router = useRouter()
  const fromTemplate = useCreateWorkflowFromTemplate()
  const [pendingKey, setPendingKey] = useState<string | null>(null)

  async function start(key: string, name?: string) {
    setPendingKey(key)
    try {
      const wf = await fromTemplate.mutateAsync({ template_key: key, name: name?.trim() || undefined })
      toast.success(`Created “${wf.name}”`)
      router.push(`/workflows/edit?id=${wf.id}`)
    } catch (e) {
      toast.error(errorText(e, "Failed to create workflow"))
    } finally {
      setPendingKey(null)
    }
  }

  return { pendingKey, start }
}

// ── Loops ─────────────────────────────────────────────────────────────────────

export function useAddLoop() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: ({ workflowId, ...data }: WorkflowLoopCreate & { workflowId: string }) =>
      apiFetch<WorkflowLoop>(`/api/workflows/${workflowId}/loops`, { method: "POST", body: JSON.stringify(data) }),
    onSuccess: invalidate,
  })
}

export function useUpdateLoop() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: ({ workflowId, loopId, ...data }: Partial<WorkflowLoopCreate> & { workflowId: string; loopId: string }) =>
      apiFetch<WorkflowLoop>(`/api/workflows/${workflowId}/loops/${loopId}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: invalidate,
  })
}

export function useDeleteLoop() {
  const invalidate = useInvalidateWorkflows()
  return useMutation({
    mutationFn: ({ workflowId, loopId }: { workflowId: string; loopId: string }) =>
      apiFetch(`/api/workflows/${workflowId}/loops/${loopId}`, { method: "DELETE" }),
    onSuccess: invalidate,
  })
}
