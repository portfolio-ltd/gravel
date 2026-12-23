"use client"

import { useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Loader2, Play } from "lucide-react"
import { toast } from "sonner"
import { usePreferences } from "@/contexts/PreferencesContext"
import { useMeta } from "@/hooks/useSdlc"
import { useApiKeys, useEngine } from "@/hooks/useUsers"
import { errorDetail } from "@/hooks/useTaskExtras"
import { FolderStatus, useFolderCheck } from "@/components/projects/FolderStatus"
import { EnginePicker, prefsForEngine, type EngineId } from "@/components/settings/EngineSettings"
import { Button } from "@/components/ui/button"
import { Field, Input, Select } from "@/components/ui/form"
import { apiFetch } from "@/lib/api"
import { splitRequest } from "@/lib/askBox"
import { projectNameFor, repoUrlOf } from "@/lib/quickStart"
import { rememberProject } from "@/lib/recentProjects"
import type { Project, Task } from "@/types"

/**
 * First run, one screen: what to build, existing code (optional: a folder or a repository), and who does the
 * work. Creates the project with the recommended workflow, adds the task and starts
 * it. Everything it sets can be changed later from the project and Settings.
 */
export default function QuickStart({ onStarted }: { onStarted: (projectId: string, taskId: string) => void }) {
  const qc = useQueryClient()
  const { prefs, update } = usePreferences()
  const { data: meta } = useMeta()
  const { data: keys } = useApiKeys()
  const { data: status } = useEngine()
  const savedKey = !!(keys && (keys.anthropic || keys.openai || keys.grok))
  const [repo, setRepo] = useState("")
  const folder = useFolderCheck(repo)
  const [request, setRequest] = useState("")
  const [picked, setPicked] = useState<EngineId | null>(null)
  const [provider, setProvider] = useState<"anthropic" | "openai" | "grok">("anthropic")
  const [apiKey, setApiKey] = useState("")
  const [busy, setBusy] = useState(false)
  // Default to an AI CLI that is installed here; otherwise an API key
  const choice: EngineId = picked ?? (status?.installed["claude-code"] ? "claude-code" : status?.installed.codex ? "codex" : "key")

  const { title, description } = splitRequest(request)
  const ready = title.length > 0 && !busy

  async function start(e: React.FormEvent) {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    try {
      if (choice === "key" && apiKey.trim()) {
        await apiFetch("/api/users/me/api-keys", { method: "PUT", body: JSON.stringify({ [provider]: apiKey.trim() }) })
        qc.invalidateQueries({ queryKey: ["api-keys"] })
      }
      // The API reads the engine when it queues work, so save it before starting (update() alone is debounced)
      const engine = prefsForEngine(choice)
      await apiFetch("/api/users/me/preferences", { method: "PUT", body: JSON.stringify({ preferences: { ...prefs, ...engine } }) })
      update(engine)
      qc.invalidateQueries({ queryKey: ["engine"] })

      const template = meta?.workflow_templates.find((t) => t.recommended) ?? meta?.workflow_templates[0]
      const project = await apiFetch<Project>("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          name: projectNameFor(repo), repo_url: repoUrlOf(repo), workflow_template: template?.key,
          default_model: prefs.defaultModel ?? meta?.default_model,
        }),
      })
      const task = await apiFetch<Task>(`/api/projects/${project.id}/tasks`, {
        method: "POST", body: JSON.stringify({ title, description }),
      })
      await apiFetch(`/api/projects/${project.id}/tasks/${task.id}/start`, { method: "POST" })
      rememberProject(project.id)
      for (const key of ["projects", "tasks", "project", "board", "running", "metrics"]) {
        qc.invalidateQueries({ queryKey: [key] })
      }
      toast.success("Started. The first stage is running.")
      onStarted(project.id, task.id)
    } catch (err) {
      toast.error(errorDetail(err, "Could not start"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={start} className="surface mb-6 overflow-hidden" aria-label="Start your first task">
      <div className="border-b bg-glow px-5 py-4">
        <h2 className="text-base font-semibold">Give your engineers their first task</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          They analyze it, ask what is unclear, plan, build and review. You approve the plan and the result.
        </p>
      </div>
      <div className="grid gap-5 p-5 lg:grid-cols-2">
        <div className="space-y-4">
          <Field label="What should they build?">
            <textarea
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              rows={4}
              autoFocus
              placeholder="Add a CSV export to the invoices page, with a test."
              className="w-full resize-none rounded-lg border bg-background px-3 py-2 text-sm leading-relaxed placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </Field>
          <Field label="Existing code" hint="Optional. A folder on this computer or a GitHub repository (owner/repo). Gravel maps the code first so engineers follow what is already there. Private GitHub repos need a token under Integrations.">
            <Input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="/Users/you/code/my-app" className="font-mono text-xs"
              spellCheck={false} autoCapitalize="off" autoCorrect="off" />
            <FolderStatus input={repo} check={folder} />
          </Field>
        </div>
        <div className="space-y-3">
          <p className="text-xs font-medium">Who does the work?</p>
          <EnginePicker value={choice} onChange={setPicked} installed={status?.installed} />
          {choice === "key" && !savedKey && (
            <div className="grid grid-cols-[8rem_1fr] gap-2">
              <Select value={provider} onChange={(e) => setProvider(e.target.value as typeof provider)} aria-label="Provider">
                <option value="anthropic">Anthropic</option>
                <option value="openai">OpenAI</option>
                <option value="grok">Grok (xAI)</option>
              </Select>
              <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API key (optional: without one you see sample output)"
                aria-label="API key" autoComplete="off" spellCheck={false} className="font-mono text-xs" />
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t px-5 py-3">
        <p className="text-xs text-muted-foreground">
          Creates a project with the recommended workflow. You can change everything later.
        </p>
        <Button type="submit" disabled={!ready}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Start
        </Button>
      </div>
    </form>
  )
}
