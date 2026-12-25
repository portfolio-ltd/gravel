/** Small rules of the Projects page and the new-project dialog that hold no React. */

export const PROJECT_TABS = ["tasks", "code", "sources", "changelog", "settings"] as const

export type ProjectTab = (typeof PROJECT_TABS)[number]

/** The tab a `?tab=` link names; anything else opens Tasks. */
export function projectTab(value: string | null | undefined): ProjectTab {
  return (PROJECT_TABS as readonly string[]).includes(value ?? "") ? (value as ProjectTab) : "tasks"
}

/** What the PRD upload takes: the API refuses every other type. */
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
