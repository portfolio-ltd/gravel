"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { apiFetch, apiUpload } from "@/lib/api"
import { invalidateTaskLists } from "@/hooks/useTasks"

export function useParseAgent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: { project_id: string; model?: string }) =>
      apiFetch<{ tasks: Array<{ title: string; description: string; priority: string; type: string }> }>(
        "/api/agent/parse",
        { method: "POST", body: JSON.stringify(data) }
      ),
    // Parsing replaces the project's unstarted tasks: every list that shows tasks is out of date
    onSuccess: (_: unknown, { project_id }: { project_id: string; model?: string }) => invalidateTaskLists(qc, project_id),
  })
}

export function useRunAgent() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (projectId: string) =>
      apiFetch(`/api/agent/run/${projectId}`, { method: "POST" }),
    onSuccess: (_: unknown, projectId: string) => {
      qc.invalidateQueries({ queryKey: ["project", projectId] })
      qc.invalidateQueries({ queryKey: ["projects"] })
    },
  })
}

export function useUploadFile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ projectId, file, fileType }: { projectId: string; file: File; fileType: "prd" | "design" }) => {
      const fd = new FormData()
      fd.append("project_id", projectId)
      fd.append("file_type", fileType)
      fd.append("file", file)
      return apiUpload<{ file_path: string; filename: string }>("/api/files/upload", fd)
    },
    onSuccess: (_: unknown, { projectId }: { projectId: string; file: File; fileType: "prd" | "design" }) => {
      qc.invalidateQueries({ queryKey: ["project", projectId] })
      qc.invalidateQueries({ queryKey: ["projects"] })
    },
  })
}
