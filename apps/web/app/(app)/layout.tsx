"use client"

import { Loader2 } from "lucide-react"
import AppShell from "@/components/AppShell"
import { useAuth } from "@/contexts/AuthContext"

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, error } = useAuth()

  // Nothing below may query the API until it has answered once
  if (isLoading || !user) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        {error ? (
          <>
            <p className="text-sm font-semibold">Gravel could not start its local service</p>
            <p className="max-w-md text-xs text-muted-foreground">{error}. Quit and reopen the app; if it keeps happening, the log is in the app\u2019s data folder.</p>
          </>
        ) : (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Starting" />
        )}
      </div>
    )
  }

  return <AppShell>{children}</AppShell>
}
