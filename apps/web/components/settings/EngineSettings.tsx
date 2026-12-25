"use client"

import { Check, KeyRound, Laptop, Loader2 } from "lucide-react"
import { usePreferences } from "@/contexts/PreferencesContext"
import { useApiKeys, useEngine } from "@/hooks/useUsers"
import { SectionCard } from "@/components/ui/page"
import { hasAnyApiKey } from "@/lib/labels"
import { cn } from "@/lib/utils"

export type EngineId = "claude-code" | "codex" | "key"

export const ENGINES: { id: EngineId; icon: typeof Laptop; title: string; hint: string; install?: string }[] = [
  { id: "claude-code", icon: Laptop, title: "Claude Code", hint: "Your Claude sign-in on this computer. No API key.", install: "Install Claude Code and sign in, then reopen Gravel." },
  { id: "codex", icon: Laptop, title: "Codex", hint: "Your ChatGPT sign-in on this computer. No API key.", install: "Install the Codex CLI and sign in, then reopen Gravel." },
  { id: "key", icon: KeyRound, title: "API key", hint: "Anthropic, OpenAI or Grok. Without a key, stages show sample output." },
]

/** The engine choice as radio cards; shared by Settings and Home's first-run box. */
export function EnginePicker({ value, onChange, installed }: {
  value: EngineId
  onChange: (engine: EngineId) => void
  installed?: { "claude-code": boolean; codex: boolean }
}) {
  return (
    <div role="radiogroup" aria-label="Who does the work?" className="space-y-2">
      {ENGINES.map((e) => {
        const missing = e.id !== "key" && installed !== undefined && !installed[e.id]
        return (
          <button
            key={e.id}
            type="button"
            role="radio"
            aria-checked={value === e.id}
            disabled={missing}
            onClick={() => onChange(e.id)}
            className={cn(
              "flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
              value === e.id ? "border-primary bg-primary/5" : "hover:bg-accent/60",
              missing && "cursor-not-allowed opacity-60 hover:bg-transparent",
            )}
          >
            <e.icon className={cn("mt-0.5 h-4 w-4 shrink-0", value === e.id ? "text-primary" : "text-muted-foreground")} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{e.title}</span>
              <span className="block text-xs text-muted-foreground">{missing ? `Not found on this computer. ${e.install}` : e.hint}</span>
            </span>
            {value === e.id && <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
          </button>
        )
      })}
    </div>
  )
}

export function engineFromPrefs(prefs: { runOn: "machine" | null; executor: "claude-code" | "codex" }): EngineId {
  return prefs.runOn === "machine" ? prefs.executor : "key"
}

export function prefsForEngine(engine: EngineId): { runOn: "machine" | null; executor?: "claude-code" | "codex" } {
  return engine === "key" ? { runOn: null } : { runOn: "machine", executor: engine }
}

export default function EngineSettings() {
  const { prefs, update } = usePreferences()
  const { data: status } = useEngine(true)
  const { data: keys } = useApiKeys()
  const engine = engineFromPrefs(prefs)
  const hasKey = hasAnyApiKey(keys)

  return (
    <SectionCard title="AI engine" description="Who does the work when a stage runs. You can switch at any time; work in progress finishes first.">
      <EnginePicker value={engine} onChange={(e) => update(prefsForEngine(e))} installed={status?.installed} />
      <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
        {engine === "key" ? (
          hasKey ? "Stages run with your saved API key." : "No API key saved yet: stages show sample output until you add one below."
        ) : status?.running ? (
          <><span className="h-2 w-2 rounded-full bg-success" /> Ready. {engine === "codex" ? "Codex" : "Claude Code"} picks up work as soon as it is queued.</>
        ) : (
          <><Loader2 className="h-3 w-3 animate-spin" /> Starting {engine === "codex" ? "Codex" : "Claude Code"}…</>
        )}
      </p>
    </SectionCard>
  )
}
