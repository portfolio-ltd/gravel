"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiFetch } from "@/lib/api"
import type { Engineer, EngineerUpdate } from "@/types"

export function useEngineers() {
  return useQuery<Engineer[]>({
    queryKey: ["engineers"],
    queryFn: () => apiFetch("/api/engineers"),
  })
}

export function useUpdateEngineer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...data }: Partial<EngineerUpdate> & { id: string }) =>
      apiFetch<Engineer>(`/api/engineers/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["engineers"] }),
  })
}

export function useDeleteEngineer() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/api/engineers/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["engineers"] }),
  })
}
