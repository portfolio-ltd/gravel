/**
 * Board helpers that hold no React: the lane label and the reorder calls a
 * drag turns into.
 */
import { TASK_STATUS_LABELS } from "@/lib/labels"

/** A lane's heading. Status lanes use the app's own spelling; stage lanes are named by the workflow. */
export function columnLabel(column: { key: string; label?: string | null; status?: string | null }): string {
  const own = column.status ? (TASK_STATUS_LABELS as Record<string, string>)[column.status] : undefined
  return own ?? column.label ?? column.key
}

export interface LaneCard {
  id: string
  project_id: string
}

export interface ReorderRequest {
  projectId: string
  items: { id: string; position: number }[]
}

/**
 * The calls that save a lane after `activeId` was dropped on `overId`.
 *
 * `lane` is the whole lane in the order shown, cards hidden by a filter
 * included. A lane is sorted by `position`, across projects on the
 * all-projects board, so every card gets its new index in the lane.
 * `POST /api/projects/{id}/tasks/reorder` only writes tasks of that project,
 * so the cards are grouped: one request per project, each with its own cards.
 *
 * Returns null when nothing moved or a card is not in the lane.
 */
export function reorderRequests(lane: readonly LaneCard[], activeId: string, overId: string): ReorderRequest[] | null {
  const from = lane.findIndex((card) => card.id === activeId)
  const to = lane.findIndex((card) => card.id === overId)
  if (from < 0 || to < 0 || from === to) return null

  const next = lane.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)

  const byProject = new Map<string, ReorderRequest>()
  next.forEach((card, position) => {
    let request = byProject.get(card.project_id)
    if (!request) {
      request = { projectId: card.project_id, items: [] }
      byProject.set(card.project_id, request)
    }
    request.items.push({ id: card.id, position })
  })
  return [...byProject.values()]
}
