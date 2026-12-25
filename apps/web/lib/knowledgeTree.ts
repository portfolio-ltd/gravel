/**
 * Knowledge pages listed as a tree: each page under the page it sits under.
 */

export interface TreeItem {
  id: string
  parent_id?: string | null
}

export interface TreeRow<T> {
  entry: T
  depth: number
}

/**
 * Orders entries depth first, keeping the given order among siblings. An entry
 * whose parent is not in the list is a top-level row.
 *
 * Every entry comes out exactly once. The API refuses a parent that would make
 * a cycle, but stored data is not trusted to be free of one: an entry that is
 * part of a parent cycle (or is its own parent) is listed at the top level
 * instead of being left out, and whatever sits under it stays under it.
 */
export function orderAsTree<T extends TreeItem>(entries: readonly T[]): TreeRow<T>[] {
  const ids = new Set(entries.map((e) => e.id))
  const parentOf = new Map<string, string>()
  for (const e of entries) {
    if (e.parent_id && ids.has(e.parent_id)) parentOf.set(e.id, e.parent_id)
  }

  const children = new Map<string | null, T[]>()
  for (const e of entries) {
    const parent = onCycle(e.id, parentOf) ? null : parentOf.get(e.id) ?? null
    const siblings = children.get(parent)
    if (siblings) siblings.push(e)
    else children.set(parent, [e])
  }

  const out: TreeRow<T>[] = []
  const placed = new Set<T>()
  const walk = (parent: string | null, depth: number) => {
    for (const e of children.get(parent) ?? []) {
      if (placed.has(e)) continue
      placed.add(e)
      out.push({ entry: e, depth })
      walk(e.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

/** True when following parents from `start` leads back to `start`. */
function onCycle(start: string, parentOf: ReadonlyMap<string, string>): boolean {
  const seen = new Set([start])
  let current = parentOf.get(start)
  while (current !== undefined) {
    if (current === start) return true
    // A cycle further up that `start` only hangs under
    if (seen.has(current)) return false
    seen.add(current)
    current = parentOf.get(current)
  }
  return false
}
