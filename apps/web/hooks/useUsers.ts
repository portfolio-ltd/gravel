"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { apiFetch } from "@/lib/api"
import type { ApiKeysMasked, EngineStatus, User } from "@/types"

export function useUpdateMe() {
  return useMutation({
    mutationFn: (data: { name: string }) => apiFetch<User>("/api/users/me", { method: "PATCH", body: JSON.stringify(data) }),
  })
}

export function useApiKeys() {
  return useQuery<ApiKeysMasked>({ queryKey: ["api-keys"], queryFn: () => apiFetch("/api/users/me/api-keys") })
}

export function useSaveApiKeys() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (keys: ApiKeysMasked) => apiFetch("/api/users/me/api-keys", { method: "PUT", body: JSON.stringify(keys) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["api-keys"] }),
  })
}

/** Who does the AI work: the chosen engine, whether the built-in runner is up, which AI CLIs are installed. */
export function useEngine(poll = false) {
  return useQuery<EngineStatus>({
    queryKey: ["engine"],
    queryFn: () => apiFetch("/api/users/me/engine"),
    refetchInterval: poll ? 4000 : false,
  })
}
