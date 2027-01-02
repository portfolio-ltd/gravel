/** Small rules of the Projects page and the new-project dialog that hold no React. */

export const PROJECT_TABS = ["tasks", "code", "sources", "changelog", "settings"] as const

export type ProjectTab = (typeof PROJECT_TABS)[number]

/** The tab a `?tab=` link names; anything else opens Tasks. */
export function projectTab(value: string | null | undefined): ProjectTab {
  return (PROJECT_TABS as readonly string[]).includes(value ?? "") ? (value as ProjectTab) : "tasks"
}

/** What the page needs of a task to tell whether it can start. */
export interface StartableTask {
  id: string
  status: string
  workflow_stage_id?: string | null
  depends_on?: string[] | null
}

/** True once a task has been put on a stage or has left "pending": how the API reads a project's state. */
export function hasStarted(task: StartableTask): boolean {
  return task.status !== "pending" || !!task.workflow_stage_id
}

/**
 * The tasks "Run engineers" picks up: the pending ones that wait for no other
 * task of the project (a dependency outside the list does not hold a task back).
 * A task that was stopped is pending again and is among them.
 */
export function startableTasks<T extends StartableTask>(tasks: readonly T[]): T[] {
  const status = new Map(tasks.map((t) => [t.id, t.status]))
  return tasks.filter((t) =>
    t.status === "pending" && (t.depends_on ?? []).every((id) => !status.has(id) || status.get(id) === "done"),
  )
}

/** Which "Next:" hint the project page shows. */
export type NextStepKind = "add-task" | "answer" | "all-done" | "start" | "start-more" | "next-follows" | "working"

/**
 * What to do next in a project, from where its tasks stand. Something that
 * waits for you comes before starting more work. `unstarted` counts the tasks
 * that can start and never have. In a project that keeps going, unstarted
 * tasks need nothing from you while a task is in work: the next one follows it.
 */
export function nextStep(counts: {
  total: number; started: number; done: number; waiting: number; unstarted: number; keepGoing?: boolean
}): NextStepKind {
  if (counts.total === 0) return "add-task"
  if (counts.waiting > 0) return "answer"
  if (counts.done === counts.total) return "all-done"
  if (counts.unstarted > 0) {
    if (counts.started === 0) return "start"
    return counts.keepGoing && counts.started > counts.done ? "next-follows" : "start-more"
  }
  return "working"
}

/** What a PRD import takes: the API refuses every other type. */
export const PRD_FILE_EXTENSIONS = [".pdf", ".md", ".txt"] as const

/** The `accept` value for a PRD file input. */
export const PRD_FILE_ACCEPT = PRD_FILE_EXTENSIONS.join(",")

/** How the accepted types read in a sentence. */
export const PRD_FILE_TYPES_TEXT = "PDF, Markdown or plain text"

/** True when a file's name ends in one of the accepted PRD extensions (a dropped file skips the picker's filter). */
export function isPrdFile(name: string | null | undefined): boolean {
  const lower = (name ?? "").trim().toLowerCase()
  return PRD_FILE_EXTENSIONS.some((ext) => lower.length > ext.length && lower.endsWith(ext))
}

/** What to say about a chosen file that is not one of the accepted types. */
export function notPrdFileText(name: string): string {
  return `“${name}” is not a ${PRD_FILE_TYPES_TEXT} file (${PRD_FILE_EXTENSIONS.join(", ")}).`
}
