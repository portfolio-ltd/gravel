"use client"

import { Suspense, useEffect, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import {
  Check, ChevronRight, Cpu, Download, ExternalLink, FileText, FolderOpen, GitBranch, Lightbulb, List, Loader2,
  MoreHorizontal, Network, Pencil, Play, Plus, RefreshCw, Trash2, Upload, Wifi, WifiOff, X, Zap,
} from "lucide-react"
import { toast } from "sonner"
import { GithubIcon } from "@/components/icons/Brand"
import { Button, buttonVariants } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown"
import { Field, Input, Segmented, Select, Switch } from "@/components/ui/form"
import { FolderStatus, useFolderCheck } from "@/components/projects/FolderStatus"
import { EmptyState, SectionCard } from "@/components/ui/page"
import { useConfirm } from "@/components/ui/confirm"
import DictationButton from "@/components/ui/dictation-button"
import WorkflowStepper from "@/components/WorkflowStepper"
import TaskCard from "@/components/TaskCard"
import TaskDetailPanel from "@/components/TaskDetailPanel"
import ChangelogItem from "@/components/ChangelogItem"
import CreateProjectDialog from "@/components/CreateProjectDialog"
import { Pipeline, stagesFromWorkflow } from "@/components/workflow/Pipeline"
import CodeGraphPanel from "@/components/graph/CodeGraphPanel"
import TaskGraph from "@/components/graph/TaskGraph"
import LinksPanel from "@/components/LinksPanel"
import { useProjects, useProject, useDeleteProject, useAdvanceProject, useUpdateProject } from "@/hooks/useProjects"
import { useWorkflows } from "@/hooks/useWorkflows"
import { useTasks, useUpdateTask, useDeleteTask, useCreateTask } from "@/hooks/useTasks"
import { useProjectSocket } from "@/hooks/useProjectSocket"
import { useRunAgent, useUploadFile, useParseAgent } from "@/hooks/useAgent"
import { useImportIssues, useMeta } from "@/hooks/useSdlc"
import { appendTranscript } from "@/lib/dictation"
import { errorText, PROJECT_PHASE_HINTS, PROJECT_PHASE_LABELS, PROJECT_PHASES } from "@/lib/labels"
import { PRD_FILE_ACCEPT, projectTab, type ProjectTab } from "@/lib/projectPage"
import { rememberProject } from "@/lib/recentProjects"
import { cn, formatRelativeTime } from "@/lib/utils"
import type { Project, ProjectDetail as ProjectDetailData, Task, TaskStatus } from "@/types"
import { HelpHint, Tooltip } from "@/components/ui/tooltip"
import { useAttentionTasks } from "@/hooks/useBoard"

const STATUS_BADGE: Record<string, string> = {
  setup:    "bg-slate-100 text-slate-600",
  running:  "bg-blue-100 text-blue-700",
  qa:       "bg-amber-100 text-amber-700",
  review:   "bg-purple-100 text-purple-700",
  done:     "bg-emerald-100 text-emerald-700",
  deployed: "bg-green-100 text-green-800",
}

/** What "Advance" does from each phase. */
const ADVANCE_HINT: Record<string, string> = {
  setup: "Moves the project to Building. Needs at least one task.",
  running: "Moves the project to QA. Needs at least one finished task.",
  qa: "Moves the project to Review.",
  review: "Marks the project Done.",
  done: "Marks the project Deployed.",
}

const CAN_RUN: Record<string, boolean> = { setup: true, running: true, qa: true, review: true }
const CAN_ADVANCE: Record<string, boolean> = { setup: true, running: true, qa: true, review: true, done: true }

// ── Settings cards ────────────────────────────────────────────────────────────

function WorkflowSettings({ project }: { project: Project }) {
  const updateProject = useUpdateProject(project.id)
  const { data: workflows } = useWorkflows()
  const attached = workflows?.find((w) => w.id === project.workflow_id)

  async function handleChange(value: string) {
    try {
      await updateProject.mutateAsync({ workflow_id: value || null })
      toast.success(value ? "Workflow attached" : "Workflow detached — default pipeline")
    } catch (e) {
      toast.error(errorText(e, "Failed to change workflow"))
    }
  }

  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><GitBranch className="h-4 w-4 text-muted-foreground" /> Workflow</span>}
      description="Changing it is blocked while tasks are mid-workflow."
      actions={<Link href="/workflows" className="text-xs font-medium text-primary hover:underline">Manage</Link>}
    >
      <Select value={project.workflow_id ?? ""} onChange={(e) => handleChange(e.target.value)} disabled={updateProject.isPending} aria-label="Workflow">
        <option value="">Default pipeline (groom → build → test)</option>
        {(workflows ?? []).map((wf) => <option key={wf.id} value={wf.id}>{wf.name}</option>)}
      </Select>
      {attached && <Pipeline stages={stagesFromWorkflow(attached.stages)} size="sm" className="mt-3" />}
    </SectionCard>
  )
}

function RepoSettings({ project }: { project: Project }) {
  const updateProject = useUpdateProject(project.id)
  const [repoUrl, setRepoUrl] = useState(project.repo_url ?? "")
  const [branch, setBranch] = useState(project.default_branch ?? "main")
  const dirty = repoUrl !== (project.repo_url ?? "") || branch !== project.default_branch
  const folder = useFolderCheck(repoUrl)

  async function handleSave() {
    try {
      await updateProject.mutateAsync({ repo_url: repoUrl.trim() || null, default_branch: branch.trim() || "main" })
      toast.success("Repository settings saved")
    } catch (e) {
      toast.error(errorText(e, "Failed to save repository settings"))
    }
  }

  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><GitBranch className="h-4 w-4 text-muted-foreground" /> Code repository</span>}
      description="A GitHub repository or a folder on this computer. Engineers work in their own copy on a task branch: on GitHub they open a pull request, in a folder the branch lands there for you to review. Saving maps the code on the Code tab."
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
        <Field label="Repository or folder">
          <Input value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo or /Users/you/code/my-app" className="font-mono text-xs"
            spellCheck={false} autoCapitalize="off" autoCorrect="off" />
          <FolderStatus input={repoUrl} check={folder} />
        </Field>
        <Field label="Default branch">
          <Input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" className="font-mono text-xs" />
        </Field>
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" onClick={handleSave} disabled={!dirty || updateProject.isPending}>
          {updateProject.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save
        </Button>
      </div>
    </SectionCard>
  )
}

function ModelSettings({ project }: { project: Project }) {
  const updateProject = useUpdateProject(project.id)
  const { data: meta } = useMeta()
  const known = meta?.models.some((m) => m.id === project.default_model)

  async function handleChange(model: string) {
    try {
      await updateProject.mutateAsync({ default_model: model })
      toast.success("Default model updated")
    } catch (e) {
      toast.error(errorText(e, "Failed to update model"))
    }
  }

  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><Cpu className="h-4 w-4 text-muted-foreground" /> Model</span>}
      description="Used when Gravel runs stages with your API key, and by the PRD parser."
    >
      <Select value={project.default_model} onChange={(e) => handleChange(e.target.value)} disabled={updateProject.isPending} aria-label="Default model">
        {!known && <option value={project.default_model}>{project.default_model}</option>}
        {(meta?.models ?? []).map((m) => <option key={m.id} value={m.id}>{m.label} — {m.note}</option>)}
      </Select>
    </SectionCard>
  )
}

function GithubIssuesCard({ project }: { project: Project }) {
  const router = useRouter()
  const updateProject = useUpdateProject(project.id)
  const importIssues = useImportIssues(project.id)
  const [repo, setRepo] = useState(project.issues_repo ?? "")
  const [state, setState] = useState<"open" | "closed" | "all">("open")
  const [labels, setLabels] = useState("")
  useEffect(() => setRepo(project.issues_repo ?? ""), [project.issues_repo])
  const dirty = repo.trim() !== (project.issues_repo ?? "")

  async function saveRepo() {
    try {
      await updateProject.mutateAsync({ issues_repo: repo.trim() || null })
      toast.success(repo.trim() ? "Issues repository saved" : "Issues repository removed")
    } catch (e) {
      toast.error(errorText(e, "Not a valid GitHub repository"))
    }
  }

  async function toggleComments(v: boolean) {
    try {
      await updateProject.mutateAsync({ post_issue_comments: v })
    } catch (e) {
      toast.error(errorText(e, "Failed to update"))
    }
  }

  async function runImport() {
    try {
      const r = await importIssues.mutateAsync({ state, labels: labels.trim() || undefined })
      toast.success(`Imported ${r.total} issue${r.total === 1 ? "" : "s"}: ${r.created} new, ${r.updated} updated, ${r.skipped} skipped (already in progress)`)
      if (!r.authenticated) {
        toast.info("Imported anonymously — add a GitHub integration for private repos and comment sync.", {
          action: { label: "Connect GitHub", onClick: () => router.push("/integrations") },
        })
      }
    } catch (e) {
      toast.error(errorText(e, "Import failed"))
    }
  }

  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><GithubIcon className="h-4 w-4 text-muted-foreground" /> GitHub issues</span>}
      description="Import issues as tasks — acceptance criteria under an “Acceptance criteria” heading come along."
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label="Repository" className="flex-1">
          <Input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/repo" className="font-mono text-xs"
            onKeyDown={(e) => e.key === "Enter" && dirty && saveRepo()} />
        </Field>
        {dirty && (
          <Button size="sm" variant="outline" className="h-9" onClick={saveRepo} disabled={updateProject.isPending}>Save</Button>
        )}
      </div>
      {project.issues_repo && (
        <>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium">Post stage results to the issue</p>
              <p className="text-[11px] text-muted-foreground">Each stage’s summary is added as a comment (needs a GitHub integration).</p>
            </div>
            <Switch checked={project.post_issue_comments} onChange={toggleComments} disabled={updateProject.isPending} label="Post stage results to the issue" />
          </div>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Segmented
              size="sm"
              value={state}
              onChange={setState}
              options={[{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }, { value: "all", label: "All" }]}
            />
            <Input value={labels} onChange={(e) => setLabels(e.target.value)} placeholder="Labels (comma-separated, optional)" className="h-8 flex-1 text-xs" aria-label="Filter by labels" />
            <Button size="sm" onClick={runImport} disabled={importIssues.isPending}>
              {importIssues.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Import issues
            </Button>
          </div>
          <a href={`https://github.com/${project.issues_repo}/issues`} target="_blank" rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
            View on GitHub <ExternalLink className="h-3 w-3" />
          </a>
        </>
      )}
    </SectionCard>
  )
}

function PrdCard({ project }: { project: ProjectDetailData }) {
  const uploadFile = useUploadFile()
  const parseAgent = useParseAgent()
  const prdInputRef = useRef<HTMLInputElement>(null)
  const confirm = useConfirm()

  async function handlePrdFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ""
    try {
      await uploadFile.mutateAsync({ projectId: project.id, file, fileType: "prd" })
      toast.success("PRD uploaded")
    } catch (err) {
      toast.error(errorText(err, "Failed to upload PRD"))
    }
  }

  async function handleParsePrd() {
    const yes = await confirm({
      title: "Replace this project's pending tasks?",
      description: "Parsing puts the tasks found in the PRD in place of the pending tasks of this project. Tasks that are already under way are kept.",
      confirmLabel: "Replace tasks",
      destructive: true,
    })
    if (!yes) return
    try {
      const result = await parseAgent.mutateAsync({ project_id: project.id, model: project.default_model }) as { tasks: unknown[] }
      toast.success(`${result.tasks.length} tasks generated`)
    } catch (err) {
      toast.error(errorText(err, "Failed to parse PRD"))
    }
  }

  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><FileText className="h-4 w-4 text-muted-foreground" /> Product requirements</span>}
      description="Upload a PRD and let AI split it into tasks with acceptance criteria."
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 truncate text-xs text-muted-foreground">
          {project.prd_file_path ? project.prd_file_path.split("/").pop() : "No PRD attached"}
        </p>
        <div className="flex shrink-0 gap-2">
          {project.prd_file_path && (
            <Button size="sm" variant="outline" onClick={handleParsePrd} disabled={parseAgent.isPending}>
              {parseAgent.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />} Parse into tasks
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => prdInputRef.current?.click()} disabled={uploadFile.isPending}>
            {uploadFile.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {project.prd_file_path ? "Replace" : "Upload PRD"}
          </Button>
        </div>
      </div>
      <input ref={prdInputRef} type="file" className="hidden" accept={PRD_FILE_ACCEPT} onChange={handlePrdFileChange} />
    </SectionCard>
  )
}

function AddTaskForm({ projectId }: { projectId: string }) {
  const createTask = useCreateTask(projectId)
  const [title, setTitle] = useState("")

  async function handleAdd() {
    if (!title.trim()) return
    try {
      await createTask.mutateAsync({ title: title.trim() })
      setTitle("")
    } catch (e) {
      toast.error(errorText(e, "Failed to add task"))
    }
  }

  return (
    <div className="mb-3 flex items-center gap-2">
      <Input value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleAdd()}
        placeholder="Add a task — e.g. “Export invoices as CSV”" aria-label="New task title" />
      <DictationButton showInterim={false} className="shrink-0" onText={(t) => setTitle((v) => appendTranscript(v, t))} />
      <Button size="sm" className="h-9" onClick={handleAdd} disabled={!title.trim() || createTask.isPending}>
        {createTask.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add
      </Button>
    </div>
  )
}

// ── Project list + detail ────────────────────────────────────────────────────

function ProjectRow({ project, selected, onSelect, onRename }: {
  project: Project; selected: boolean; onSelect: () => void; onRename: () => void
}) {
  const deleteProject = useDeleteProject()
  const confirm = useConfirm()

  async function handleDelete() {
    const yes = await confirm({
      title: `Delete “${project.name}”?`,
      description: "The project and its tasks are removed. This cannot be undone.",
      destructive: true,
    })
    if (!yes) return
    try {
      await deleteProject.mutateAsync(project.id)
      toast.success("Project deleted")
    } catch (e) { toast.error(errorText(e, "Failed to delete project")) }
  }

  return (
    <div
      className={cn(
        "group relative rounded-xl border transition-all hover:shadow-sm",
        selected ? "border-primary/50 bg-primary/5 shadow-sm" : "bg-card hover:border-muted-foreground/30",
      )}
    >
      <button onClick={onSelect} aria-current={selected} className="w-full px-4 py-3 text-left">
        <div className="mb-1.5 flex items-center gap-2 pr-6">
          <p className="truncate text-sm font-semibold">{project.name}</p>
          <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold", STATUS_BADGE[project.status])}>
            {PROJECT_PHASE_LABELS[project.status]}
          </span>
        </div>
        <Progress value={project.progress} className="mb-1.5 h-1" />
        <p className="text-[10px] text-muted-foreground">
          {project.progress}% · {formatRelativeTime(project.updated_at)}
          {project.issues_repo && <> · <GithubIcon className="inline h-2.5 w-2.5" /> {project.issues_repo}</>}
        </p>
      </button>
      <div className="absolute right-2 top-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="rounded p-1 text-muted-foreground opacity-100 transition-all hover:bg-muted sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
              aria-label={`Actions for ${project.name}`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">
            <DropdownMenuItem onClick={onRename}>
              <Pencil className="h-3.5 w-3.5" /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={handleDelete}>
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

/** The project's name as a heading that turns into a field. Enter saves, Escape cancels. */
function ProjectName({ project, editing, onEditing }: { project: Project; editing: boolean; onEditing: (on: boolean) => void }) {
  const updateProject = useUpdateProject(project.id)
  const [name, setName] = useState(project.name)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!editing) return
    setName(project.name)
    // Started from the "…" menu, the closing menu takes focus back: claim it once that has happened
    const timer = setTimeout(() => { field.current?.focus(); field.current?.select() }, 120)
    return () => clearTimeout(timer)
  }, [editing, project.name])

  async function save() {
    const next = name.trim().replace(/\s+/g, " ")
    if (!next || next === project.name) { onEditing(false); return }
    try {
      await updateProject.mutateAsync({ name: next })
      toast.success("Project renamed")
      onEditing(false)
    } catch (e) {
      toast.error(errorText(e, "Could not rename the project"))
    }
  }

  if (!editing) {
    return (
      <span className="group/name flex min-w-0 items-center gap-1">
        <h2 className="truncate text-xl font-semibold tracking-tight">{project.name}</h2>
        <Tooltip content="Rename the project">
          <button type="button" onClick={() => onEditing(true)} aria-label="Rename the project"
            className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      </span>
    )
  }
  return (
    <form className="flex min-w-0 flex-1 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Input ref={field} autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={200} aria-label="Project name"
        onKeyDown={(e) => { if (e.key === "Escape") onEditing(false) }}
        className="h-9 min-w-0 max-w-sm flex-1 text-base font-semibold" />
      <Button type="submit" size="sm" className="h-9" disabled={!name.trim() || updateProject.isPending}>
        {updateProject.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Save
      </Button>
      <Button type="button" size="sm" variant="ghost" className="h-9 px-2" onClick={() => onEditing(false)} aria-label="Cancel renaming">
        <X className="h-3.5 w-3.5" />
      </Button>
    </form>
  )
}

/** One line under the header: what to do next in this project, from where its tasks stand. */
function NextStep({ total, started, done, waiting, canRun, canAdvance }: {
  total: number; started: number; done: number; waiting: number; canRun: boolean; canAdvance: boolean
}) {
  let text: React.ReactNode
  if (total === 0) {
    text = <>Start by adding a task below: one sentence on what you want built. Then press <b>Run engineers</b>.</>
  } else if (waiting > 0) {
    text = <>{waiting} {waiting === 1 ? "task waits" : "tasks wait"} for you. Open {waiting === 1 ? "it" : "one"} below to answer its questions or approve its stage, or see everything under <Link href="/attention" className="font-medium text-primary hover:underline">Attention</Link>.</>
  } else if (done === total) {
    text = canAdvance
      ? <>Every task is done. Add another task, or press <b>Advance</b> to move the project on.</>
      : <>Every task is done. Add another task when there is more to build.</>
  } else if (started === 0 && canRun) {
    text = <>Press <b>Run engineers</b> to start. Each task goes through analysis, a plan you approve, the build and a review.</>
  } else {
    text = <>Engineers are working. This page updates by itself; click a task to follow its stages, documents and questions.</>
  }
  return (
    <p className="mb-4 flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs leading-relaxed" aria-live="polite">
      <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="min-w-0"><span className="font-semibold">Next: </span>{text}</span>
    </p>
  )
}

function ProjectDetail({ projectId, tabParam, renaming, onRenaming }: {
  projectId: string
  /** `?tab=` from a link: the tab to show first */
  tabParam: string | null
  renaming: boolean
  onRenaming: (on: boolean) => void
}) {
  const { data: project, isLoading, isError, error, refetch, isFetching } = useProject(projectId)
  const { data: attention } = useAttentionTasks()
  const { data: tasks = [] } = useTasks(projectId)
  const updateTask = useUpdateTask(projectId)
  const deleteTask = useDeleteTask(projectId)
  const advanceProject = useAdvanceProject(projectId)
  const runAgent = useRunAgent()
  const { connected } = useProjectSocket(projectId)
  const [taskView, setTaskView] = useState<"list" | "graph">("list")
  const [tab, setTab] = useState<ProjectTab>(() => projectTab(tabParam))
  // A link that names a tab while this project is already open switches to it
  useEffect(() => { if (tabParam) setTab(projectTab(tabParam)) }, [tabParam])
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const confirm = useConfirm()

  if (isError && !project) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<FolderOpen className="h-5 w-5" />}
          title="This project could not be loaded"
          description={<>
            <span className="block">{errorText(error, "The project did not load.")}</span>
            <span className="block">Pick another project from the list, or try again.</span>
          </>}
          action={
            <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} /> Try again
            </Button>
          }
        />
      </div>
    )
  }

  if (isLoading || !project) {
    return (
      <div className="space-y-4 p-6">
        <div className="h-8 w-1/3 animate-pulse rounded-lg bg-muted" />
        <div className="h-20 animate-pulse rounded-xl bg-muted" />
        <div className="h-64 animate-pulse rounded-xl bg-muted" />
      </div>
    )
  }

  const done = tasks.filter((t) => t.status === "done").length
  const total = tasks.length

  async function handleAdvance() {
    try {
      await advanceProject.mutateAsync()
      toast.success("Project status advanced")
    } catch (err) {
      toast.error(errorText(err, "Cannot advance"))
    }
  }

  async function handleRun() {
    try {
      await runAgent.mutateAsync(projectId)
      toast.success("Engineers started — watch the board for progress")
    } catch (err) {
      toast.error(errorText(err, "Failed to start agent"))
    }
  }

  function handleStatusChange(taskId: string, status: TaskStatus) {
    updateTask.mutate({ taskId, status }, { onError: (e) => toast.error(errorText(e, "Can't change status")) })
  }

  async function handleDeleteTask(task: Task) {
    const yes = await confirm({
      title: `Delete “${task.title}”?`,
      description: "The task and its history are removed. This cannot be undone.",
      destructive: true,
    })
    if (!yes) return
    deleteTask.mutate(task.id, {
      onSuccess: () => toast.success("Task deleted"),
      onError: (e) => toast.error(errorText(e, "Could not delete the task")),
    })
  }

  const canRun = CAN_RUN[project.status]
  const canAdvance = CAN_ADVANCE[project.status]
  const waiting = (attention ?? []).filter((item) => item.project_id === projectId).length
  const statusById = new Map(tasks.map((t) => [t.id, t.status]))
  const sortedTasks = [...tasks].sort((a, b) => a.position - b.position).map((t) => ({
    ...t,
    waiting_on_count: (t.depends_on ?? []).filter((d) => statusById.has(d) && statusById.get(d) !== "done").length,
  }))
  const openTask = openTaskId ? tasks.find((t) => t.id === openTaskId) ?? null : null

  return (
    <div className="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <ProjectName project={project} editing={renaming} onEditing={onRenaming} />
            <Tooltip side="bottom" content={PROJECT_PHASE_HINTS[project.status]}>
              <span tabIndex={0} className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_BADGE[project.status])}>
                {PROJECT_PHASE_LABELS[project.status]}
              </span>
            </Tooltip>
            <Tooltip side="bottom" content={connected ? "This page updates by itself while engineers work." : "Not connected right now. Gravel keeps trying to reconnect; until then this page may be behind."}>
              <span tabIndex={0} className={cn("flex items-center gap-1 text-[10px] font-medium", connected ? "text-success" : "text-muted-foreground")}>
                {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                {connected ? "Live" : "Offline"}
              </span>
            </Tooltip>
          </div>
          <p className="text-sm text-muted-foreground">{done}/{total} tasks complete · {project.progress}% progress</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Tooltip side="bottom" content="See every task as a card in the column of the stage it is in.">
            <Link href={`/board?project=${project.id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
              Open board
            </Link>
          </Tooltip>
          {canRun && (
            <Tooltip side="bottom" content={total === 0
              ? "Add a task first. Then this starts the AI on it."
              : "Starts the AI on every task that is ready. Each task moves one stage at a time and stops where it needs your answer or approval."}>
              {/* The span keeps the hint working while the button is disabled */}
              <span tabIndex={total === 0 ? 0 : -1} className="inline-flex">
                <Button size="sm" variant="outline" onClick={handleRun} disabled={runAgent.isPending || total === 0}>
                  {runAgent.isPending ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run engineers
                </Button>
              </span>
            </Tooltip>
          )}
          {canAdvance && (
            <Tooltip side="bottom" align="end" content={`${ADVANCE_HINT[project.status]} It marks where the project stands; it does not start or approve any work.`}>
              <Button size="sm" onClick={handleAdvance} disabled={advanceProject.isPending}>
                {advanceProject.isPending ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <ChevronRight className="h-3.5 w-3.5" />} Advance
              </Button>
            </Tooltip>
          )}
        </div>
      </div>

      <NextStep total={total} started={tasks.filter((t) => t.status !== "pending").length} done={done} waiting={waiting}
        canRun={!!canRun} canAdvance={!!canAdvance} />

      <div className="surface mb-6 overflow-x-auto p-4">
        <div className="mb-3 flex items-center gap-1 text-xs font-medium text-muted-foreground">
          Where the project stands
          <HelpHint label="the project's phase" content={<>
            <span className="block font-semibold">Project phase</span>
            <span className="mt-0.5 block text-muted-foreground">
              A label you move with Advance: {PROJECT_PHASES.map((phase) => phase.label).join(", ")}. The bar below shows how many tasks are finished.
              Each task has its own stages (analysis, plan, build, review), which you see on the board and inside the task.
            </span>
          </>} />
        </div>
        <WorkflowStepper status={project.status} />
        <Progress value={project.progress} className="mt-4 h-1.5" />
      </div>

      <Tabs value={tab} onValueChange={(value) => setTab(projectTab(value))}>
        <TabsList className="mb-4">
          {([
            ["tasks", `Tasks (${total})`, "What you want built. Add a task, then open it to follow its stages, documents and questions."],
            ["code", "Code", "The map Gravel makes of your code: modules, how they depend on each other, the stack and its commands. Every run is given the part its task touches."],
            ["sources", "Sources", "Where tasks and context come from: a PRD to split into tasks, GitHub issues to import, and links to designs and specs."],
            ["changelog", "Changelog", "A record of what was finished in this project, newest first."],
            ["settings", "Settings", "This project's workflow, AI model, and the folder or repository its code is in."],
          ] as const).map(([value, label, hint]) => (
            // The hint sits inside the tab: wrapped around it, the tooltip would overwrite the tab's selected state
            <TabsTrigger key={value} value={value} className="p-0">
              <Tooltip side="bottom" content={hint}>
                <span className="px-3 py-1.5">{label}</span>
              </Tooltip>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="tasks">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="flex-1"><AddTaskForm projectId={projectId} /></div>
            <Segmented
              size="sm"
              value={taskView}
              onChange={setTaskView}
              options={[
                { value: "list", label: <span className="inline-flex items-center gap-1"><List className="h-3 w-3" /> List</span> },
                { value: "graph", label: <span className="inline-flex items-center gap-1"><Network className="h-3 w-3" /> Graph</span> },
              ]}
            />
          </div>
          {sortedTasks.length > 0 && taskView === "graph" ? (
            <TaskGraph tasks={sortedTasks} onOpen={(task) => setOpenTaskId(task.id)} />
          ) : sortedTasks.length === 0 ? (
            <EmptyState
              icon={<FolderOpen className="h-5 w-5" />}
              title="No tasks yet"
              description="Add one above, parse a PRD, or import GitHub issues from the Sources tab."
            />
          ) : (
            <div className="space-y-2">
              {sortedTasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  onClick={(t) => setOpenTaskId(t.id)}
                  onStatusChange={handleStatusChange}
                  onDelete={() => void handleDeleteTask(task)}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="code">
          <CodeGraphPanel project={project} />
        </TabsContent>

        <TabsContent value="sources" className="space-y-4">
          <PrdCard project={project} />
          <GithubIssuesCard project={project} />
          <SectionCard title="External links" description="Designs, dashboards, specs and tickets for this project. Every engineer run receives them as LINKS.md, and they appear on the knowledge map.">
            <LinksPanel entityType="project" entityId={project.id} title="" />
          </SectionCard>
        </TabsContent>

        <TabsContent value="changelog">
          {(project.changelog?.length ?? 0) === 0 ? (
            <EmptyState title="No changelog entries yet" description="Completed stages are recorded here." />
          ) : (
            <div className="pl-2">
              {project.changelog.map((entry, i) => (
                <ChangelogItem key={entry.id} entry={entry} isLast={i === project.changelog.length - 1} />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="settings" className="space-y-4">
          <WorkflowSettings project={project} />
          <ModelSettings project={project} />
          <RepoSettings key={`${project.repo_url}-${project.default_branch}`} project={project} />
        </TabsContent>
      </Tabs>

      {openTask && <TaskDetailPanel key={openTask.id} task={openTask} onClose={() => setOpenTaskId(null)} />}
    </div>
  )
}

function ProjectsView() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { data: projects = [], isLoading, isError, error, refetch, isFetching } = useProjects()
  const [createOpen, setCreateOpen] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const paramId = searchParams.get("project")

  // ?new=1 opens the create dialog (command palette deep link), then clears the flag
  useEffect(() => {
    if (searchParams.get("new") === "1") {
      setCreateOpen(true)
      const next = new URLSearchParams(searchParams)
      next.delete("new")
      router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false })
    }
  }, [searchParams, router, pathname])

  // Choosing a project starts it on its Tasks tab: a `tab` from a link belongs to the project it named
  function select(id: string) {
    router.replace(`${pathname}?project=${id}`, { scroll: false })
  }

  const selected = projects.find((p) => p.id === paramId) ?? projects[0] ?? null
  const activeId = selected?.id ?? null
  // The list failed and there is no earlier copy of it to show
  const listFailed = isError && projects.length === 0
  useEffect(() => { if (activeId) rememberProject(activeId) }, [activeId])

  return (
    <div className="flex h-full flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col border-b md:h-full md:w-72 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-4 py-3">
          <h1 className="text-sm font-semibold inline-flex items-center gap-1.5">Projects<HelpHint term="project" side="bottom" /></h1>
          <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3 w-3" /> New
          </Button>
        </div>
        {/* Small screens: a compact switcher instead of the full list */}
        {projects.length > 0 && (
          <div className="px-4 pb-3 md:hidden">
            <Select value={activeId ?? ""} onChange={(e) => select(e.target.value)} aria-label="Select project">
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
        )}
        <div className={cn("flex-1 space-y-2 overflow-y-auto p-3 pt-0 no-scrollbar", projects.length > 0 && "hidden md:block")}>
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-muted" />)
          ) : listFailed ? (
            <p className="px-2 py-10 text-center text-xs text-muted-foreground">The project list did not load.</p>
          ) : projects.length === 0 ? (
            <div className="px-2 py-10 text-center">
              <p className="text-sm font-medium">No projects yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Create one to get started.</p>
            </div>
          ) : (
            projects.map((p) => (
              <ProjectRow key={p.id} project={p} selected={p.id === activeId} onSelect={() => select(p.id)}
                onRename={() => { select(p.id); setRenamingId(p.id) }} />
            ))
          )}
        </div>
      </aside>

      <main className="min-h-0 flex-1 overflow-y-auto">
        {activeId ? (
          // Keyed by project: a half-typed task and the open tab belong to the project they were started in
          <ProjectDetail key={activeId} projectId={activeId} tabParam={paramId === activeId ? searchParams.get("tab") : null}
            renaming={renamingId === activeId} onRenaming={(on) => setRenamingId(on ? activeId : null)} />
        ) : listFailed ? (
          <div className="p-6">
            <EmptyState
              icon={<FolderOpen className="h-5 w-5" />}
              title="Your projects could not be loaded"
              description={errorText(error, "The project list did not load.")}
              action={
                <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
                  <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} /> Try again
                </Button>
              }
            />
          </div>
        ) : !isLoading ? (
          <div className="p-6">
            <EmptyState
              icon={<Zap className="h-5 w-5" />}
              title="Start your first project"
              description="Bring a PRD or a GitHub repository's issues — Gravel analyzes, plans, builds and verifies each task, with you approving every gate."
              action={<Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="h-3.5 w-3.5" /> New project</Button>}
            />
          </div>
        ) : null}
      </main>

      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(p) => select(p.id)} />
    </div>
  )
}

export default function ProjectsPage() {
  return (
    <Suspense fallback={null}>
      <ProjectsView />
    </Suspense>
  )
}
