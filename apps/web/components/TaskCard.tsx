"use client"

import { Check, ChevronDown, MoreHorizontal, Trash2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel } from "@/components/ui/dropdown"
import type { TaskStatus } from "@/types"
import { usePreferences } from "@/contexts/PreferencesContext"
import CardMeta from "@/components/sdlc/CardMeta"
import { PRIORITY_DOT, type BoardTask } from "@/components/sdlc/meta"
import { TASK_STATUSES, TASK_STATUS_LABELS } from "@/lib/labels"

const STATUS_COLORS: Record<TaskStatus, string> = {
  pending:     "bg-slate-100 text-slate-600",
  in_progress: "bg-info/10 text-info",
  qa:          "bg-warning/15 text-warning",
  done:        "bg-success/10 text-success",
}

const STATUS_PILL = "flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold"

interface TaskCardProps {
  task: BoardTask
  /** Given: the status pill is a menu of the four statuses. Left out: it is a plain label. */
  onStatusChange?: (taskId: string, status: TaskStatus) => void
  onDelete?: (taskId: string) => void
  /** Open the task (e.g. its detail panel) */
  onClick?: (task: BoardTask) => void
}

export default function TaskCard({ task, onStatusChange, onDelete, onClick }: TaskCardProps) {
  const { prefs } = usePreferences()
  const fields = prefs.board.cardFields
  const compact = prefs.board.compactCards
  const statusLabel = TASK_STATUS_LABELS[task.status] ?? task.status

  return (
    <div
      className={cn(
        "group flex items-start gap-3 rounded-xl border bg-card transition-all hover:border-primary/30 hover:shadow-sm",
        compact ? "px-3 py-2" : "px-4 py-3",
        onClick && "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
      onClick={onClick ? () => onClick(task) : undefined}
      onKeyDown={onClick ? (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(task) } } : undefined}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? `Open task ${task.title}` : undefined}
    >
      {fields.priority && (
        <div className={cn("w-1.5 h-1.5 rounded-full shrink-0 mt-2", PRIORITY_DOT[task.priority])} title={`${task.priority} priority`} />
      )}

      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium leading-snug truncate">{task.title}</p>
        {!compact && task.description && (
          <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{task.description}</p>
        )}
        {!compact && (
          <div className="mt-2">
            <CardMeta task={task} fields={fields} />
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {onStatusChange ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Status: ${statusLabel}. Change status`}
                onClick={(e) => e.stopPropagation()}
                className={cn(STATUS_PILL, "transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", STATUS_COLORS[task.status])}
              >
                {statusLabel}
                <ChevronDown className="w-2.5 h-2.5 opacity-60" />
              </button>
            </DropdownMenuTrigger>
            {/* The menu is drawn outside the card but its clicks still reach the card through React: stop them there */}
            <DropdownMenuContent align="end" className="w-40" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuLabel>Status</DropdownMenuLabel>
              {TASK_STATUSES.map((s) => (
                <DropdownMenuItem key={s} role="menuitemradio" aria-checked={s === task.status}
                  onSelect={() => { if (s !== task.status) onStatusChange(task.id, s) }}>
                  <Check className={cn("w-3.5 h-3.5", s !== task.status && "invisible")} />
                  {TASK_STATUS_LABELS[s]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className={cn(STATUS_PILL, STATUS_COLORS[task.status])}>{statusLabel}</span>
        )}

        {onDelete && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={`Actions for ${task.title}`} onClick={(e) => e.stopPropagation()}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 data-[state=open]:opacity-100 p-1 rounded hover:bg-muted transition-all">
                <MoreHorizontal className="w-3.5 h-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={() => onDelete(task.id)}
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
