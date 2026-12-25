/** Helpers for the first-run box on Home (components/home/QuickStart.tsx). */

/** True for a folder on this computer ("/Users/you/code/app", "~/code/app", "C:\\code\\app"), not a GitHub address. */
export function isFolderPath(input: string): boolean {
  const v = input.trim()
  return v.startsWith("/") || v.startsWith("~") || /^[A-Za-z]:[\\/]/.test(v)
}

/**
 * Where a project's code is, as the API takes it: https://github.com/owner/repo for an
 * "owner/repo" or GitHub URL input, a folder path as typed, undefined when blank.
 */
export function repoUrlOf(input: string): string | undefined {
  if (isFolderPath(input)) return input.trim().replace(/(?!^)[\\/]+$/, "")
  const v = input.trim().replace(/\.git$/, "").replace(/\/+$/, "")
  if (!v) return undefined
  if (/^https?:\/\//.test(v)) return v
  return `https://github.com/${v.replace(/^github\.com\//, "")}`
}

/** A project name from the repository or folder ("acme/web-app" → "web-app"), or a plain default. */
export function projectNameFor(repoInput: string): string {
  const url = repoUrlOf(repoInput)
  const last = url?.split(/[\\/]/).filter(Boolean).pop()
  if (last && isFolderPath(repoInput)) return last === "~" ? "My first project" : last
  return last && !last.includes(".") ? last : last?.replace(/\.[a-z]+$/i, "") || "My first project"
}

/** What an earlier press of Start already made; pressing it again continues from there. */
export interface StartProgress<P, T> {
  project?: P
  task?: T
}

export interface StartSteps<P, T> {
  createProject: () => Promise<P>
  createTask: (project: P) => Promise<T>
  startTask: (project: P, task: T) => Promise<unknown>
  /** True when a failed start says the task is in fact started. Asked only when the task came from an earlier press. */
  alreadyStarted?: (error: unknown) => boolean
}

/**
 * The first-run box's three calls: create the project, add the task, start it.
 * Each is made at most once however often Start is pressed: what `done` holds is
 * reused, and `remember` is told as soon as a step has made something, so a
 * failure in a later step never leads to a second project or a second task.
 */
export async function startFirstTask<P, T>(
  done: StartProgress<P, T>,
  steps: StartSteps<P, T>,
  remember: (progress: StartProgress<P, T>) => void,
): Promise<{ project: P; task: T }> {
  const project = done.project ?? await steps.createProject()
  if (!done.project) remember({ project })
  const taskFromEarlier = done.project !== undefined && done.task !== undefined
  const task = taskFromEarlier ? done.task as T : await steps.createTask(project)
  if (!taskFromEarlier) remember({ project, task })
  try {
    await steps.startTask(project, task)
  } catch (error) {
    // The earlier start may have reached the service although its answer was lost
    if (!(taskFromEarlier && steps.alreadyStarted?.(error))) throw error
  }
  return { project, task }
}

/** 1536 → "1.5 KB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ["KB", "MB", "GB"]
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}
