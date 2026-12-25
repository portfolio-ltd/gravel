"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useAuth } from "@/contexts/AuthContext"
import { apiFetch } from "@/lib/api"
import type { ProviderKey } from "@/lib/labels"
import type { ApiKeysMasked, EngineStatus, User } from "@/types"

export function useUpdateMe() {
  const { setUser } = useAuth()
  return useMutation({
    mutationFn: (data: { name: string }) => apiFetch<User>("/api/users/me", { method: "PATCH", body: JSON.stringify(data) }),
    // The greeting, the avatar and the menu read the user from the context
    onSuccess: (saved) => setUser(saved),
  })
}

export function useApiKeys() {
  return useQuery<ApiKeysMasked>({ queryKey: ["api-keys"], queryFn: () => apiFetch("/api/users/me/api-keys") })
}

/**
 * Saves the providers that are sent and keeps the rest: a value replaces that
 * provider's key, `""` removes it (see `apiKeyChanges` in lib/labels).
 */
export function useSaveApiKeys() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (keys: Partial<Record<ProviderKey, string>>) =>
      apiFetch("/api/users/me/api-keys", { method: "PUT", body: JSON.stringify(keys) }),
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
