"use client"

import Link from "next/link"
import { Check, Compass, X } from "lucide-react"
import { useAuth } from "@/contexts/AuthContext"
import { usePreferences } from "@/contexts/PreferencesContext"
import { useAttentionTasks, useWorkspaceMetrics } from "@/hooks/useBoard"
import { useProjects } from "@/hooks/useProjects"
import { useApiKeys, useEngine } from "@/hooks/useUsers"
import { openGuide } from "@/components/onboarding/Guide"
import { engineFromPrefs } from "@/components/settings/EngineSettings"
import { Button, buttonVariants } from "@/components/ui/button"
import { gettingStartedSteps } from "@/lib/gettingStarted"
import { hasAnyApiKey } from "@/lib/labels"
import { cn } from "@/lib/utils"

/**
 * The first few things to do in Gravel, ticked off from what has really
 * happened (an engine chosen, a project made, a task run, a task finished).
 * Hidden with its own button; the account menu brings it back.
 */
export default function GettingStarted({ className }: { className?: string }) {
  const { user } = useAuth()
  const { prefs, update } = usePreferences()
  const { data: keys } = useApiKeys()
  const { data: engineStatus } = useEngine()
  const { data: projects } = useProjects()
  const { data: metrics } = useWorkspaceMetrics()
  const { data: attention } = useAttentionTasks()

  // Saved preferences arrive a moment after the page: read the account too, so a hidden list never flashes
  const hidden = prefs.gettingStartedHidden || !!user?.preferences?.gettingStartedHidden
  if (!user || hidden || !keys || !engineStatus || !projects || !metrics) return null

  const engine = engineFromPrefs(prefs)
  const steps = gettingStartedSteps({
    engineReady: engine === "key" ? hasAnyApiKey(keys) : engineStatus.installed[engine],
    engineName: engine === "key" ? "an API key" : engine === "codex" ? "Codex" : "Claude Code",
    projects: projects.length,
    projectsWithCode: projects.filter((p) => !!p.repo_url).length,
    tasks: metrics.total_tasks,
    workStarted: metrics.runs_active > 0 || metrics.stages_completed_week > 0 || metrics.total_tokens > 0,
    taskFinished: projects.some((p) => p.progress > 0),
    waiting: attention?.length ?? 0,
  })
  const required = steps.filter((s) => !s.optional)
  const doneCount = required.filter((s) => s.done).length
  const allDone = doneCount === required.length
  const next = steps.find((s) => !s.done && !s.optional)

  return (
    <section className={cn("surface p-4", className)} aria-label="Getting started">
      <div className="flex flex-wrap items-center gap-2">
        <Compass className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold">{allDone ? "You have done the whole loop" : "Getting started"}</h2>
        <span className="text-xs text-muted-foreground">{doneCount} of {required.length} done</span>
        <div className="ml-auto flex items-center gap-1">
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={openGuide}>How Gravel works</Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => update({ gettingStartedHidden: true })}
            aria-label="Hide getting started">
            <X className="h-3.5 w-3.5" /> Hide
          </Button>
        </div>
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(doneCount / required.length) * 100}%` }} />
      </div>
      <ol className="mt-3 space-y-1">
        {steps.map((step) => {
          const current = step === next
          return (
            <li key={step.id} className={cn("flex items-start gap-3 rounded-lg px-2 py-2", current && "bg-primary/5")}>
              <span className={cn(
                "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold",
                step.done ? "border-success bg-success text-success-foreground" : current ? "border-primary text-primary" : "text-muted-foreground",
              )}>
                {step.done ? <Check className="h-3 w-3" /> : steps.indexOf(step) + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm font-medium", step.done && "text-muted-foreground")}>
                  {step.title}
                  {step.optional && <span className="ml-1.5 text-xs font-normal text-muted-foreground">optional</span>}
                  <span className="sr-only">{step.done ? " (done)" : " (to do)"}</span>
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{step.detail}</p>
              </div>
              {!step.done && step.href && (
                <Link href={step.href} className={cn(buttonVariants({ size: "sm", variant: current ? "default" : "outline" }), "h-7 shrink-0 text-xs")}>
                  {step.action}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
