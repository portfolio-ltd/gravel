/**
 * Pure helpers for the harness editor (app/(app)/harnesses/edit).
 *
 * Tool lists are typed into one text field, separated by commas or new lines.
 * The field keeps what the person typed; these turn that text into the stored
 * list and back, so the field is never rewritten mid-word.
 */

/** The typed text as a list: trimmed, empty items dropped. `null` when nothing is listed. */
export function parseList(text: string): string[] | null {
  const items = text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
  return items.length ? items : null
}

/** A stored list as field text. */
export function formatList(list: readonly string[] | null | undefined): string {
  return (list ?? []).join(", ")
}

/** True when two stored lists hold the same items in the same order; `null`, `undefined` and `[]` are all "none". */
export function sameList(a: readonly string[] | null | undefined, b: readonly string[] | null | undefined): boolean {
  const x = a ?? []
  const y = b ?? []
  return x.length === y.length && x.every((item, i) => item === y[i])
}

/**
 * The text a field should show for `list`, given what it shows now: the typed
 * text stays while it still stands for that list (a trailing comma, extra
 * spaces), and is replaced only when the list was changed from somewhere else.
 */
export function listFieldText(current: string, list: readonly string[] | null | undefined): string {
  return sameList(parseList(current), list) ? current : formatList(list)
}

/** A subagent's name as it is stored: letters, digits, "_" and "-"; anything else becomes "-". */
export function subagentName(typed: string): string {
  return typed.trim().replace(/[^a-zA-Z0-9_-]/g, "-")
}

/**
 * `agents` with the subagent `from` renamed to `to`, keeping its place in the
 * order. `null` when another subagent already has that name (renaming must not
 * overwrite it) or when `from` does not exist.
 */
export function renameSubagent<T>(agents: Record<string, T>, from: string, to: string): Record<string, T> | null {
  const has = (name: string) => Object.prototype.hasOwnProperty.call(agents, name)
  if (!has(from)) return null
  if (to === from) return agents
  if (!to || has(to)) return null
  const next: Record<string, T> = {}
  for (const key of Object.keys(agents)) next[key === from ? to : key] = agents[key]
  return next
}
