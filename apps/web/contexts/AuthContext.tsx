"use client"

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { apiFetch } from "@/lib/api"
import { errorText } from "@/lib/labels"
import type { User } from "@/types"

interface AuthContextValue {
  /** The one person this installation belongs to; null until the local API answers */
  user: User | null
  isLoading: boolean
  /** Set when the local API can't be reached, so the shell can say so instead of spinning */
  error: string | null
  /** Put a freshly saved user in place (after a profile change), so the greeting and avatar follow at once */
  setUser: (user: User) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

/** Gravel is a single-person desktop app: there is no sign-in, only the local user. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load(attempt: number) {
      try {
        const me = await apiFetch<User>("/api/users/me")
        if (!cancelled) { setUser(me); setError(null); setIsLoading(false) }
      } catch (e) {
        if (cancelled) return
        // The API may still be starting; keep trying for a while before giving up
        if (attempt < 20) setTimeout(() => load(attempt + 1), 500)
        else { setError(errorText(e, "The Gravel service did not start")); setIsLoading(false) }
      }
    }
    load(0)
    return () => { cancelled = true }
  }, [])

  return <AuthContext.Provider value={{ user, isLoading, error, setUser }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider")
  return ctx
}
