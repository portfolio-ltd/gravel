"use client"

import Link from "next/link"
import { Laptop, Loader2 } from "lucide-react"
import { usePreferences } from "@/contexts/PreferencesContext"
import { useApiKeys, useEngine } from "@/hooks/useUsers"
import { engineFromPrefs } from "@/components/settings/EngineSettings"
import { hasAnyApiKey } from "@/lib/labels"
import { cn } from "@/lib/utils"

/**
 * Says plainly who will do the work when nobody can yet: the chosen AI CLI is
 * still starting or isn't installed, or there is no key so stages show sample
 * output. Hidden once real work can happen.
 */
export default function ConnectEngineer({ className }: { className?: string }) {
  const { prefs } = usePreferences()
  const { data: keys } = useApiKeys()
  const { data: status } = useEngine(true)
  if (!keys || !status) return null
  const engine = engineFromPrefs(prefs)
  const name = engine === "codex" ? "Codex" : "Claude Code"

  if (engine !== "key") {
    if (status.running) return null
    const missing = !status.installed[engine]
    return (
      <section className={cn("surface flex flex-wrap items-center gap-x-3 gap-y-2 p-4 text-sm", className)} aria-label="AI engine">
        {missing ? <Laptop className="h-4 w-4 text-warning" /> : <Loader2 className="h-4 w-4 animate-spin text-primary" />}
        <span className="min-w-0 flex-1">
          <b className="font-semibold">{missing ? `${name} was not found on this computer.` : `Starting ${name}…`}</b>{" "}
          <span className="text-muted-foreground">
            {missing ? "Queued work waits until it is installed and signed in, or you pick another engine." : "Queued work starts in a moment."}
          </span>
        </span>
        <Link href="/settings?tab=engine" className="text-xs font-medium text-primary hover:underline">Change engine</Link>
      </section>
    )
  }
  if (hasAnyApiKey(keys)) return null
  return (
    <section className={cn("surface flex flex-wrap items-center gap-x-3 gap-y-2 p-4 text-sm", className)} aria-label="AI engine">
      <Laptop className="h-4 w-4 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <b className="font-semibold">Stages show sample output for now.</b>{" "}
        <span className="text-muted-foreground">For real work, use Claude Code or Codex on this computer, or add an API key.</span>
      </span>
      <Link href="/settings?tab=engine" className="text-xs font-medium text-primary hover:underline">Choose an engine</Link>
    </section>
  )
}
