"use client"

import { useMemo, useState } from "react"
import GraphView, { type GraphNode, type NodeTone } from "@/components/graph/GraphView"
import { TASK_STATUS_LABELS } from "@/lib/labels"
import type { Task, TaskStatus } from "@/types"

const STATUS_TONE: Record<TaskStatus, NodeTone> = {
  pending: "default",
  in_progress: "info",
  qa: "warning",
  done: "success",
}

/** Tasks as a dependency graph: arrows run from a task to the tasks waiting on it. */
export default function TaskGraph({ tasks, onOpen }: {
  tasks: Task[]
  /** Open the selected task (its detail panel) */
  onOpen?: (task: Task) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks])

  const { nodes, edges } = useMemo(() => {
    const ordered = [...tasks].sort((a, b) => a.position - b.position)
    const nodes: GraphNode[] = ordered.map((t) => {
      const waiting = (t.depends_on ?? []).filter((d) => byId.get(d) && byId.get(d)!.status !== "done").length
      return {
        id: t.id,
        label: t.title,
        sublabel: waiting && t.status !== "done" ? `Waiting on ${waiting}` : TASK_STATUS_LABELS[t.status],
        tone: STATUS_TONE[t.status],
      }
    })
    const edges = ordered.flatMap((t) => (t.depends_on ?? []).filter((d) => byId.has(d)).map((d) => ({ source: d, target: t.id })))
    return { nodes, edges }
  }, [tasks, byId])

  const hasEdges = edges.length > 0
  const current = selected ? byId.get(selected) : null

  return (
    <div>
      <GraphView nodes={nodes} edges={edges} selectedId={selected} onSelect={setSelected}
        ariaLabel="Task dependency graph" nodeWidth={200} className="max-h-[560px]" />
      <p className="mt-2 text-[11px] text-muted-foreground">
        {hasEdges
          ? "Arrows run from a task to the tasks that depend on it. Tasks start once everything they depend on is done; independent tasks run in parallel."
          : onOpen
            ? "No dependencies yet: every task can start at once. Select a task and open it to add them under “Depends on”. Tasks drafted from a PRD come with theirs."
            : "No dependencies yet — every task can start at once. Add them from a task's panel on the board. Tasks drafted from a PRD come with theirs."}
      </p>
      {current && (
        <div className="mt-3 rounded-lg border bg-background p-3 text-xs">
          <div className="flex items-start justify-between gap-3">
            <p className="min-w-0 font-medium">{current.title}</p>
            {onOpen && (
              <button type="button" onClick={() => onOpen(current)}
                className="shrink-0 rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                Open task
              </button>
            )}
          </div>
          <p className="mt-1 text-muted-foreground">
            Depends on: {(current.depends_on ?? []).map((d) => byId.get(d)?.title).filter(Boolean).join(", ") || "nothing"}
          </p>
          <p className="mt-0.5 text-muted-foreground">
            Needed by: {tasks.filter((t) => (t.depends_on ?? []).includes(current.id)).map((t) => t.title).join(", ") || "nothing"}
          </p>
        </div>
      )}
    </div>
  )
}
