"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiFetch, apiUpload } from "@/lib/api"
import { invalidateTaskLists } from "@/hooks/useTasks"
import type { PRD, PRDChatResponse, PRDListItem, PRDStatus, TaskDraft } from "@/types"

export function usePRDs(status?: PRDStatus | "") {
  return useQuery<PRDListItem[]>({
    queryKey: ["prds", status || "all"],
    queryFn: () => apiFetch(`/api/prds${status ? `?status=${status}` : ""}`),
  })
}

export function usePRD(id: string | null | undefined) {
  return useQuery<PRD>({
    queryKey: ["prds", id],
    queryFn: () => apiFetch(`/api/prds/${id}`),
    enabled: !!id,
  })
}

function useInvalidatePRDs() {
  const qc = useQueryClient()
  return (id?: string) => {
    qc.invalidateQueries({ queryKey: ["prds"] })
    if (id) qc.invalidateQueries({ queryKey: ["prds", id] })
  }
}

export function useCreatePRD() {
  const invalidate = useInvalidatePRDs()
  return useMutation({
    mutationFn: (data: { title: string; summary?: string; body_markdown?: string }) =>
      apiFetch<PRD>("/api/prds", { method: "POST", body: JSON.stringify(data) }),
    onSuccess: () => invalidate(),
  })
}

export function useUpdatePRD() {
  const invalidate = useInvalidatePRDs()
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string; title?: string; summary?: string; body_markdown?: string; status?: PRDStatus }) =>
      apiFetch<PRD>(`/api/prds/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: (_, { id }) => invalidate(id),
  })
}

export function useDeletePRD() {
  const invalidate = useInvalidatePRDs()
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/prds/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidate(),
  })
}

export function usePRDChat() {
  const invalidate = useInvalidatePRDs()
  return useMutation({
    mutationFn: ({ prdId, message, model }: { prdId: string; message: string; model?: string }) =>
      apiFetch<PRDChatResponse>(`/api/prds/${prdId}/chat`, { method: "POST", body: JSON.stringify({ message, model }) }),
    onSuccess: (_, { prdId }) => invalidate(prdId),
  })
}

/** A PRD from a file (.pdf, .md, .txt): the file's text becomes the body, its name the title. */
export function useImportPRD() {
  const invalidate = useInvalidatePRDs()
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData()
      form.append("file", file)
      return apiUpload<PRD>("/api/prds/import", form)
    },
    onSuccess: () => invalidate(),
  })
}

/** Ask the AI engine for task drafts from the PRD. Nothing is saved; 400 when no AI engine is chosen. */
export function usePRDSplit() {
  return useMutation({
    mutationFn: ({ prdId, model }: { prdId: string; model?: string }) =>
      apiFetch<{ tasks: TaskDraft[] }>(`/api/prds/${prdId}/split`, { method: "POST", body: JSON.stringify({ model }) }),
  })
}

/** Create the kept drafts as tasks in each chosen project. */
export function useConvertPRD() {
  const qc = useQueryClient()
  const invalidate = useInvalidatePRDs()
  return useMutation({
    mutationFn: ({ prdId, ...body }: { prdId: string; project_ids: string[]; tasks: TaskDraft[] }) =>
      apiFetch<{ created_count: number }>(`/api/prds/${prdId}/convert`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (_, { prdId, project_ids }) => {
      invalidate(prdId)
      for (const projectId of project_ids) invalidateTaskLists(qc, projectId)
    },
  })
}
