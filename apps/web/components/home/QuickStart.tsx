"use client"

import { useState } from "react"
import Link from "next/link"
import { useQueryClient } from "@tanstack/react-query"
import { CircleAlert, Loader2, Play } from "lucide-react"
import { toast } from "sonner"
import { usePreferences } from "@/contexts/PreferencesContext"
import { useMeta } from "@/hooks/useSdlc"
import { useApiKeys, useEngine } from "@/hooks/useUsers"
import { FolderStatus, useFolderCheck } from "@/components/projects/FolderStatus"
import { EnginePicker, prefsForEngine, type EngineId } from "@/components/settings/EngineSettings"
import { Button } from "@/components/ui/button"
import DictationButton from "@/components/ui/dictation-button"
import { Field, Input, Select } from "@/components/ui/form"
import { apiFetch } from "@/lib/api"
import { splitRequest } from "@/lib/askBox"
import { appendTranscript } from "@/lib/dictation"
import { errorText, hasAnyApiKey, PROVIDERS, type ProviderKey } from "@/lib/labels"
import { projectNameFor, repoUrlOf, startFirstTask, type StartProgress } from "@/lib/quickStart"
import { rememberProject } from "@/lib/recentProjects"
import { ApiError, type Project, type Task } from "@/types"

/**
 * First run, one screen: what to build, existing code (optional: a folder or a repository), and who does the
 * work. Creates the project with the recommended workflow, adds the task and starts
 * it. Everything it sets can be changed later from the project and Settings.
 *
 * If a later call fails, what was already created is kept and reused when Start
 * is pressed again, so there is never a second project or task. `onUnfinished`
 * tells Home to keep this box on screen until that start has gone through.
 */
export default function QuickStart({ onStarted, onUnfinished }: {
  onStarted: (projectId: string, taskId: string) => void
  onUnfinished?: (unfinished: boolean) => void
}) {
  const qc = useQueryClient()
  const { prefs, update } = usePreferences()
  const { data: meta } = useMeta()
  const { data: keys } = useApiKeys()
  const { data: status } = useEngine()
  const savedKey = hasAnyApiKey(keys)
  const [repo, setRepo] = useState("")
  const folder = useFolderCheck(repo)
  const [request, setRequest] = useState("")
  const [picked, setPicked] = useState<EngineId | null>(null)
  const [provider, setProvider] = useState<ProviderKey>("anthropic")
  const [apiKey, setApiKey] = useState("")
  const [busy, setBusy] = useState(false)
  // What an earlier press of Start already created (the project, then the task)
  const [created, setCreated] = useState<StartProgress<Project, Task>>({})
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

      const { project, task } = await startFirstTask<Project, Task>(created, {
        createProject: () => {
          const template = meta?.workflow_templates.find((t) => t.recommended) ?? meta?.workflow_templates[0]
          return apiFetch<Project>("/api/projects", {
            method: "POST",
            body: JSON.stringify({
              name: projectNameFor(repo), repo_url: repoUrlOf(repo), workflow_template: template?.key,
              default_model: prefs.defaultModel ?? meta?.default_model,
            }),
          })
        },
        createTask: (p) => apiFetch<Task>(`/api/projects/${p.id}/tasks`, {
          method: "POST", body: JSON.stringify({ title, description }),
        }),
        startTask: (p, t) => apiFetch(`/api/projects/${p.id}/tasks/${t.id}/start`, { method: "POST" }),
        // 409 on a repeated start: the first one reached the service after all
        alreadyStarted: (err) => err instanceof ApiError && err.status === 409,
      }, (progress) => { setCreated(progress); onUnfinished?.(true) })
      rememberProject(project.id)
      for (const key of ["projects", "tasks", "project", "board", "running", "metrics"]) {
        qc.invalidateQueries({ queryKey: [key] })
      }
      setCreated({})
      setRequest("")
      onUnfinished?.(false)
      toast.success("Started. The first stage is running.")
      onStarted(project.id, task.id)
    } catch (err) {
      toast.error(errorText(err, "Could not start"))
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
              readOnly={!!created.task}
              aria-label="What should they build?"
              placeholder="Add a CSV export to the invoices page, with a test."
              className="w-full resize-none rounded-lg border bg-background px-3 py-2 text-sm leading-relaxed placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring read-only:opacity-70"
            />
            {!created.task && (
              <DictationButton size="sm" className="flex w-full justify-end" onText={(t) => setRequest((v) => appendTranscript(v, t))} />
            )}
          </Field>
          <Field label="Existing code" hint="Optional. A folder on this computer or a GitHub repository (owner/repo). Gravel maps the code first so engineers follow what is already there. To map a private GitHub repository, connect GitHub under Settings → GitHub.">
            <Input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="/Users/you/code/my-app" className="font-mono text-xs"
              spellCheck={false} autoCapitalize="off" autoCorrect="off" disabled={!!created.project} aria-label="Existing code" />
            {!created.project && <FolderStatus input={repo} check={folder} />}
          </Field>
        </div>
        <div className="space-y-3">
          <p className="text-xs font-medium">Who does the work?</p>
          <EnginePicker value={choice} onChange={setPicked} installed={status?.installed} />
          {choice === "key" && !savedKey && (
            <div className="grid grid-cols-[8rem_1fr] gap-2">
              <Select value={provider} onChange={(e) => setProvider(e.target.value as ProviderKey)} aria-label="Provider">
                {PROVIDERS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </Select>
              <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API key (optional: without one you see sample output)"
                aria-label="API key" autoComplete="off" spellCheck={false} className="font-mono text-xs" />
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t px-5 py-3">
        {created.project ? (
          <p className="flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground" role="status">
            <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
            <span>
              {created.task
                ? <>The project “{created.project.name}” and its task were created, but the task did not start. Press Start to try again: nothing is created twice.</>
                : <>The project “{created.project.name}” was created, but its task was not added. Press Start to try again: the same project is used.</>}
              {" "}
              <Link href={`/projects?project=${created.project.id}`} className="font-medium text-primary hover:underline">Open the project</Link>
            </span>
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Creates a project with the recommended workflow. You can change everything later.
          </p>
        )}
        <Button type="submit" disabled={!ready}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Start
        </Button>
      </div>
    </form>
  )
}
