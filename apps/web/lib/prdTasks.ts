/**
 * The rules of the "Turn into tasks" dialog (components/PRDConvertDialog.tsx)
 * that hold no React: the rows it lists, what it sends, and what it says.
 */
import { ApiError, type TaskDraft } from "@/types"

/** One line of the dialog: a draft, whether it is kept, and its title as edited. */
export interface DraftRow {
  key: string
  keep: boolean
  title: string
  draft: TaskDraft
}

/** A task typed in by hand: a title and nothing else. */
export function manualDraft(title: string): TaskDraft {
  return { ref: null, title: title.trim(), description: "", priority: "medium", type: "feature", acceptance_criteria: [], depends_on: [] }
}

/** An empty hand-typed row. `key` must be unique among the rows. */
export function manualRow(key: string, title = ""): DraftRow {
  return { key, keep: true, title, draft: manualDraft(title) }
}

/** The rows for the drafts the AI engine proposed, all kept to begin with. */
export function rowsFromDrafts(drafts: readonly TaskDraft[]): DraftRow[] {
  return drafts.map((draft, i) => ({ key: `draft-${draft.ref ?? `x${i}`}-${i}`, keep: true, title: draft.title, draft }))
}

/**
 * The rows after "Draft tasks" answered: the new drafts replace the earlier
 * ones, and the titles typed in by hand stay, after them.
 */
export function mergeDrafts(rows: readonly DraftRow[], drafts: readonly TaskDraft[]): DraftRow[] {
  const typed = rows.filter((row) => row.draft.ref === null && row.title.trim())
  return [...rowsFromDrafts(drafts), ...typed]
}

/** The drafts to create: the ticked rows that have a title, with the title as edited and nothing else changed. */
export function keptDrafts(rows: readonly DraftRow[]): TaskDraft[] {
  return rows
    .filter((row) => row.keep && row.title.trim())
    .map((row) => ({ ...row.draft, title: row.title.trim() }))
}

/** The body of `POST /api/prds/{id}/convert`. */
export function convertPayload(projectIds: Iterable<string>, rows: readonly DraftRow[]): { project_ids: string[]; tasks: TaskDraft[] } {
  return { project_ids: [...new Set(projectIds)], tasks: keptDrafts(rows) }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * What a draft carries besides its title, as short words: priority, type,
 * "3 criteria", "waits for 2". A draft waits only for drafts that are kept:
 * the API drops the others.
 */
export function draftFacts(draft: TaskDraft, keptRefs?: ReadonlySet<number>): string[] {
  if (draft.ref === null) return []
  const waits = draft.depends_on.filter((ref) => !keptRefs || keptRefs.has(ref)).length
  return [
    `${draft.priority} priority`,
    draft.type,
    ...(draft.acceptance_criteria.length ? [plural(draft.acceptance_criteria.length, "criterion", "criteria")] : []),
    ...(waits ? [`waits for ${waits}`] : []),
  ]
}

/** The refs of the rows that are kept, for `draftFacts`. */
export function keptRefs(rows: readonly DraftRow[]): Set<number> {
  return new Set(keptDrafts(rows).flatMap((draft) => (draft.ref === null ? [] : [draft.ref])))
}

/** The line above the Create button: what pressing it does, or what is still missing. */
export function summaryText(tasks: number, projectNames: readonly string[]): string {
  if (tasks === 0) return "Tick or type at least one task."
  if (projectNames.length === 0) return "Choose the project the tasks go into."
  if (projectNames.length === 1) return `${plural(tasks, "task")} will be added to “${projectNames[0]}”.`
  return `${plural(tasks, "task")} will be added to each of ${projectNames.length} projects (${tasks * projectNames.length} in all).`
}

/** What the toast says once the tasks exist. */
export function createdText(count: number): string {
  return `${plural(count, "task")} created`
}

export const NO_ENGINE_TEXT = "Choose an AI engine under Settings to draft tasks from it."

/**
 * What to say when "Draft tasks" did not answer with drafts. The API's own
 * sentence is shown as it is. After an import the PRD is already saved, and the
 * line says so first: not having an AI engine does not undo the import.
 */
export function draftProblemText(error: unknown, justImported = false): string {
  const detail = error instanceof ApiError ? error.detail : error instanceof Error ? error.message : ""
  const said = detail.trim() || (error instanceof ApiError && error.status === 400 ? NO_ENGINE_TEXT : "The tasks could not be drafted.")
  return justImported ? `Saved under PRDs. ${said}` : said
}
