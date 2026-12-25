"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { apiUpload, apiFetch } from "@/lib/api"
import type { EvidenceArtifact, ArtifactType } from "@/types"

export function useUploadArtifact() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ runId, file, artifactType }: { runId: string; file: File; artifactType: ArtifactType }) => {
      const fd = new FormData()
      fd.append("task_run_id", runId)
      fd.append("artifact_type", artifactType)
      fd.append("file", file)
      return apiUpload<EvidenceArtifact>("/api/artifacts/upload", fd)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["task-runs"] }),  // runs embed their artifacts
  })
}

export function useDeleteArtifact() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (artifactId: string) => apiFetch(`/api/artifacts/${artifactId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["task-runs"] }),
  })
}
