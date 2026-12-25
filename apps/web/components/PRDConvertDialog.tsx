"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ChevronDown, ChevronRight, Info, Loader2, Plus, Sparkles, X } from "lucide-react"
import { toast } from "sonner"
import { useProjects } from "@/hooks/useProjects"
import { usePRDSplit, useConvertPRD } from "@/hooks/usePRDs"
import { Button } from "@/components/ui/button"
import { useConfirm } from "@/components/ui/confirm"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/form"
import { errorText } from "@/lib/labels"
import {
  convertPayload, createdText, draftFacts, draftProblemText, keptDrafts, keptRefs, manualRow, mergeDrafts, summaryText,
  type DraftRow,
} from "@/lib/prdTasks"
import { cn } from "@/lib/utils"
import { ApiError, type PRD } from "@/types"

/**
 * "Turn into tasks": the one way from a PRD to tasks. "Draft tasks" asks the AI
 * engine for drafts; each can be unticked or retitled, and titles can be typed
 * in by hand. Create adds the kept ones to every chosen project.
 */
export default function PRDConvertDialog({ prd, onClose, projectIds, model, draftOnOpen = false, justImported = false }: {
  prd: Pick<PRD, "id" | "title">
  onClose: () => void
  /** Projects that are chosen to begin with */
  projectIds?: readonly string[]
  /** The model that drafts the tasks (a project's own model); left out, the API uses its default */
  model?: string
  /** Ask for drafts as soon as the dialog opens */
  draftOnOpen?: boolean
  /** The PRD was made from a file a moment ago: if no drafts come, the dialog says it is saved all the same */
  justImported?: boolean
}) {
  const { data: projects } = useProjects()
  const split = usePRDSplit()
  const convert = useConvertPRD()
  const confirm = useConfirm()
  const [selected, setSelected] = useState<Set<string>>(() => new Set(projectIds ?? []))
  const [rows, setRows] = useState<DraftRow[]>([])
  const [open, setOpen] = useState<Set<string>>(new Set())
  // Why "Draft tasks" gave no drafts, and whether choosing an AI engine would help
  const [problem, setProblem] = useState<{ text: string; engine: boolean } | null>(null)
  const nextKey = useRef(0)

  const drafted = rows.some((row) => row.draft.ref !== null)
  const kept = keptDrafts(rows)
  const refs = keptRefs(rows)
  const chosen = (projects ?? []).filter((p) => selected.has(p.id))

  async function draft() {
    if (split.isPending) return
    if (drafted && !(await confirm({
      title: "Draft the tasks again?",
      description: "The drafted tasks in the list are replaced, with any changes you made to them. Titles you typed in stay.",
      confirmLabel: "Draft again",
    }))) return
    setProblem(null)
    try {
      const { tasks } = await split.mutateAsync({ prdId: prd.id, model })
      if (tasks.length === 0) setProblem({ text: "No tasks were found in this PRD. Type the titles in below.", engine: false })
      else setRows((now) => mergeDrafts(now, tasks))
    } catch (e) {
      setProblem({ text: draftProblemText(e, justImported), engine: e instanceof ApiError && e.status === 400 })
    }
  }

  // After an import the drafts are asked for straight away (once: an effect can run twice in development)
  const asked = useRef(false)
  useEffect(() => {
    if (!draftOnOpen || asked.current) return
    asked.current = true
    void draft()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftOnOpen])

  function toggleProject(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function patchRow(key: string, patch: Partial<Pick<DraftRow, "keep" | "title">>) {
    setRows((now) => now.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  function toggleOpen(key: string) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function create() {
    try {
      const res = await convert.mutateAsync({ prdId: prd.id, ...convertPayload(chosen.map((p) => p.id), rows) })
      toast.success(createdText(res.created_count))
      onClose()
    } catch (e) {
      toast.error(errorText(e, "The tasks could not be created"))
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !convert.isPending) onClose() }}>
      <DialogContent className="flex max-h-[85vh] max-w-xl flex-col gap-0 p-0">
        <DialogHeader className="border-b px-5 pb-4 pt-5">
          <DialogTitle className="pr-6 text-base">Turn into tasks</DialogTitle>
          <DialogDescription className="truncate text-xs">From “{prd.title}”.</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <section>
            <h3 className="mb-1.5 text-xs font-medium text-foreground/80">Add the tasks to</h3>
            <div className="flex flex-wrap gap-2">
              {(projects ?? []).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toggleProject(p.id)}
                  aria-pressed={selected.has(p.id)}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-xs transition-colors",
                    selected.has(p.id) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
                  )}
                >
                  {p.name}
                </button>
              ))}
              {projects && projects.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No projects yet. <Link href="/projects?new=1" className="font-medium text-primary hover:underline">Create one</Link> first.
                </p>
              )}
            </div>
          </section>

          <section>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-foreground/80">Tasks</h3>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void draft()} disabled={split.isPending}>
                {split.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                {drafted ? "Draft again" : "Draft tasks"}
              </Button>
            </div>

            {split.isPending && (
              <p className="mb-2 flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground" role="status">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> Your AI engine is reading the PRD. This can take a minute.
              </p>
            )}
            {problem && !split.isPending && (
              <p className="mb-2 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs" role="alert">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                <span>
                  {problem.text}
                  {problem.engine && <> <Link href="/settings?tab=engine" className="font-medium text-primary hover:underline">Open Settings</Link></>}
                </span>
              </p>
            )}
            {rows.length === 0 && !split.isPending && !problem && (
              <p className="mb-2 text-xs text-muted-foreground">
                Draft tasks lets your AI engine read the PRD and propose tasks with a description and acceptance criteria. You choose which ones to keep. You can also type titles in yourself.
              </p>
            )}

            <ul className="space-y-2">
              {rows.map((row, i) => {
                const facts = draftFacts(row.draft, refs)
                const typed = row.draft.ref === null
                const details = row.draft.description.trim() || row.draft.acceptance_criteria.length > 0
                const shown = open.has(row.key)
                return (
                  <li key={row.key} className={cn("rounded-lg border px-2.5 py-2", !row.keep && "opacity-60")}>
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={row.keep}
                        onChange={(e) => patchRow(row.key, { keep: e.target.checked })}
                        aria-label={`Create task ${i + 1}: ${row.title || "no title yet"}`}
                        className="h-4 w-4 shrink-0 accent-primary"
                      />
                      <Input
                        value={row.title}
                        onChange={(e) => patchRow(row.key, { title: e.target.value })}
                        placeholder="Task title"
                        aria-label={`Title of task ${i + 1}`}
                        autoFocus={typed && !row.title}
                        maxLength={300}
                        className="h-8 flex-1"
                      />
                      {details && (
                        <button type="button" onClick={() => toggleOpen(row.key)} aria-expanded={shown}
                          aria-label={`${shown ? "Hide" : "Show"} the description of task ${i + 1}`}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                          {shown ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                      )}
                      {typed && (
                        <button type="button" onClick={() => setRows((now) => now.filter((r) => r.key !== row.key))}
                          aria-label={`Remove task ${i + 1}`}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {facts.length > 0 && <p className="mt-1 pl-6 text-[11px] text-muted-foreground">{facts.join(" · ")}</p>}
                    {shown && (
                      <div className="mt-1.5 space-y-1.5 pl-6 text-xs text-muted-foreground">
                        {row.draft.description.trim() && <p className="whitespace-pre-wrap">{row.draft.description.trim()}</p>}
                        {row.draft.acceptance_criteria.length > 0 && (
                          <ul className="list-disc space-y-0.5 pl-4">
                            {row.draft.acceptance_criteria.map((criterion, n) => <li key={n}>{criterion}</li>)}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            <Button size="sm" variant="outline" className="mt-2 h-7 text-xs"
              onClick={() => setRows((now) => [...now, manualRow(`typed-${nextKey.current++}`)])}>
              <Plus className="h-3 w-3" /> Add a task
            </Button>
          </section>

          <p className="text-[11px] text-muted-foreground">
            A drafted task keeps its description and acceptance criteria. A title you type in gets the whole PRD as its description.
            The PRD is then marked Converted.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">
          <p className="mr-auto min-w-0 text-xs text-muted-foreground" aria-live="polite">{summaryText(kept.length, chosen.map((p) => p.name))}</p>
          <Button variant="outline" size="sm" onClick={onClose} disabled={convert.isPending}>Cancel</Button>
          <Button size="sm" onClick={() => void create()} disabled={kept.length === 0 || chosen.length === 0 || convert.isPending}>
            {convert.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {kept.length > 0 ? `Create ${kept.length} ${kept.length === 1 ? "task" : "tasks"}` : "Create tasks"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
