import { describe, expect, it } from "vitest"
import { orderAsTree, type TreeItem } from "./knowledgeTree"

const rows = (entries: TreeItem[]) => orderAsTree(entries).map((r) => `${"  ".repeat(r.depth)}${r.entry.id}`)

describe("orderAsTree", () => {
  it("lists children under their parent, in the given order", () => {
    expect(rows([
      { id: "b", parent_id: "a" },
      { id: "a", parent_id: null },
      { id: "d" },
      { id: "c", parent_id: "b" },
      { id: "e", parent_id: "a" },
    ])).toEqual(["a", "  b", "    c", "  e", "d"])
  })

  it("puts an entry at the top level when its parent is not in the list", () => {
    expect(rows([{ id: "a", parent_id: "filtered-away" }, { id: "b", parent_id: "a" }])).toEqual(["a", "  b"])
  })

  it("keeps the members of a parent cycle, as top-level rows", () => {
    expect(rows([
      { id: "a", parent_id: "b" },
      { id: "b", parent_id: "a" },
      { id: "c", parent_id: null },
    ])).toEqual(["a", "b", "c"])
    expect(rows([
      { id: "x", parent_id: "z" },
      { id: "y", parent_id: "x" },
      { id: "z", parent_id: "y" },
    ])).toEqual(["x", "y", "z"])
  })

  it("keeps an entry that is its own parent", () => {
    expect(rows([{ id: "a", parent_id: "a" }, { id: "b", parent_id: "a" }])).toEqual(["a", "  b"])
  })

  it("leaves pages that hang under a cycle where they are", () => {
    expect(rows([
      { id: "leaf", parent_id: "child" },
      { id: "child", parent_id: "a" },
      { id: "a", parent_id: "b" },
      { id: "b", parent_id: "a" },
    ])).toEqual(["a", "  child", "    leaf", "b"])
  })

  it("returns every entry exactly once, whatever the parents say", () => {
    const entries: TreeItem[] = [
      { id: "1", parent_id: "2" }, { id: "2", parent_id: "3" }, { id: "3", parent_id: "1" },
      { id: "4", parent_id: "4" }, { id: "5", parent_id: "4" }, { id: "6", parent_id: "gone" },
      { id: "7", parent_id: "6" }, { id: "8" }, { id: "9", parent_id: "2" },
    ]
    const out = orderAsTree(entries)
    expect(out).toHaveLength(entries.length)
    expect(new Set(out.map((r) => r.entry)).size).toBe(entries.length)
    expect(orderAsTree([])).toEqual([])
  })
})
