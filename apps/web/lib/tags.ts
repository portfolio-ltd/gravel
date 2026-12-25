/**
 * The tag picker's rules, kept apart from its markup: which tags a typed name
 * matches, when the name can become a new tag, and which colour that tag gets.
 */
import type { Tag } from "@/types"

/** The API stores a tag name in 100 characters. */
export const TAG_NAME_MAX = 100

/** Colours handed to new tags in turn; the first is the API's own default. */
export const TAG_COLORS: readonly string[] = [
  "#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6", "#64748b",
]

type Named = Pick<Tag, "name">

/** A typed name as it would be saved: outer spaces dropped, inner runs of spaces made one. */
export function cleanTagName(typed: string): string {
  return typed.trim().replace(/\s+/g, " ")
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Tags whose name contains what was typed, ignoring case; all of them for an empty search. */
export function matchingTags<T extends Named>(tags: readonly T[], typed: string): T[] {
  const q = cleanTagName(typed).toLowerCase()
  return q ? tags.filter((t) => t.name.toLowerCase().includes(q)) : [...tags]
}

/** The name to offer as "Create tag …", or null when it is empty, too long or already a tag. */
export function tagNameToCreate(tags: readonly Named[], typed: string): string | null {
  const name = cleanTagName(typed)
  if (!name || name.length > TAG_NAME_MAX) return null
  return tags.some((t) => same(t.name, name)) ? null : name
}

/** The colour for the next new tag: the palette colour the existing tags use least. */
export function nextTagColor(tags: readonly Pick<Tag, "color">[]): string {
  const used = new Map<string, number>()
  for (const t of tags) {
    const c = t.color.toLowerCase()
    used.set(c, (used.get(c) ?? 0) + 1)
  }
  let best = TAG_COLORS[0]
  for (const c of TAG_COLORS) {
    if ((used.get(c) ?? 0) < (used.get(best) ?? 0)) best = c
  }
  return best
}

export type TagPickerRow<T extends Named> = { kind: "tag"; tag: T } | { kind: "create"; name: string }

/** What the open picker lists for the typed text: the matching tags, then the create row when one applies. */
export function tagPickerRows<T extends Named>(tags: readonly T[], typed: string): TagPickerRow<T>[] {
  const rows: TagPickerRow<T>[] = matchingTags(tags, typed).map((tag) => ({ kind: "tag", tag }))
  const name = tagNameToCreate(tags, typed)
  if (name) rows.push({ kind: "create", name })
  return rows
}

/**
 * The row Enter acts on when none was chosen with the arrow keys: the tag whose
 * name is exactly what was typed, otherwise the first row.
 */
export function defaultRowIndex<T extends Named>(rows: readonly TagPickerRow<T>[], typed: string): number {
  const name = cleanTagName(typed)
  const exact = rows.findIndex((r) => r.kind === "tag" && same(r.tag.name, name))
  return exact >= 0 ? exact : 0
}
