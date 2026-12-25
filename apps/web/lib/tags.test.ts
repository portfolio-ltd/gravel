import { describe, it, expect } from "vitest"
import {
  cleanTagName, defaultRowIndex, matchingTags, nextTagColor, TAG_COLORS, TAG_NAME_MAX, tagNameToCreate, tagPickerRows,
} from "./tags"

const tags = [
  { id: "1", name: "bug", color: "#6366f1" },
  { id: "2", name: "Backend", color: "#0ea5e9" },
  { id: "3", name: "needs design", color: "#6366f1" },
]

describe("cleanTagName", () => {
  it("trims and collapses spaces", () => {
    expect(cleanTagName("  needs   design ")).toBe("needs design")
    expect(cleanTagName("   ")).toBe("")
  })
})

describe("matchingTags", () => {
  it("returns every tag for an empty search", () => {
    expect(matchingTags(tags, "")).toEqual(tags)
    expect(matchingTags(tags, "  ")).toEqual(tags)
  })

  it("matches part of a name, ignoring case", () => {
    expect(matchingTags(tags, "B").map((t) => t.name)).toEqual(["bug", "Backend"])
    expect(matchingTags(tags, "DESIGN").map((t) => t.name)).toEqual(["needs design"])
    expect(matchingTags(tags, "zzz")).toEqual([])
  })
})

describe("tagNameToCreate", () => {
  it("offers a name that is not a tag yet", () => {
    expect(tagNameToCreate(tags, " urgent ")).toBe("urgent")
    expect(tagNameToCreate([], "first")).toBe("first")
  })

  it("offers a new name even when it is part of an existing one", () => {
    expect(tagNameToCreate(tags, "bu")).toBe("bu")
  })

  it("does not offer an empty name or one that exists in any letter case", () => {
    expect(tagNameToCreate(tags, "")).toBeNull()
    expect(tagNameToCreate(tags, "   ")).toBeNull()
    expect(tagNameToCreate(tags, "BUG")).toBeNull()
    expect(tagNameToCreate(tags, "backend")).toBeNull()
    expect(tagNameToCreate(tags, "needs  design")).toBeNull()
  })

  it("does not offer a name longer than the API stores", () => {
    expect(tagNameToCreate([], "x".repeat(TAG_NAME_MAX))).toHaveLength(TAG_NAME_MAX)
    expect(tagNameToCreate([], "x".repeat(TAG_NAME_MAX + 1))).toBeNull()
  })
})

describe("nextTagColor", () => {
  it("starts with the first palette colour", () => {
    expect(nextTagColor([])).toBe(TAG_COLORS[0])
  })

  it("picks the first colour the existing tags use least", () => {
    expect(nextTagColor(tags)).toBe(TAG_COLORS[2])
    expect(nextTagColor([{ color: TAG_COLORS[0].toUpperCase() }])).toBe(TAG_COLORS[1])
  })

  it("goes round again when every colour is taken once", () => {
    expect(nextTagColor(TAG_COLORS.map((color) => ({ color })))).toBe(TAG_COLORS[0])
  })

  it("only hands out six-digit hex colours, which the tag chip needs", () => {
    for (const c of TAG_COLORS) expect(c).toMatch(/^#[0-9a-f]{6}$/)
    expect(new Set(TAG_COLORS).size).toBe(TAG_COLORS.length)
  })
})

describe("tagPickerRows / defaultRowIndex", () => {
  it("lists all tags and no create row for an empty search", () => {
    expect(tagPickerRows(tags, "")).toEqual(tags.map((tag) => ({ kind: "tag", tag })))
  })

  it("puts the create row after the matches", () => {
    const rows = tagPickerRows(tags, "bu")
    expect(rows).toEqual([{ kind: "tag", tag: tags[0] }, { kind: "create", name: "bu" }])
    expect(defaultRowIndex(rows, "bu")).toBe(0)
  })

  it("shows only the create row when nothing matches", () => {
    const rows = tagPickerRows(tags, "urgent")
    expect(rows).toEqual([{ kind: "create", name: "urgent" }])
    expect(defaultRowIndex(rows, "urgent")).toBe(0)
  })

  it("has no create row for an existing name, and Enter lands on that tag", () => {
    const more = [{ id: "0", name: "debug", color: "#6366f1" }, ...tags]
    const rows = tagPickerRows(more, "Bug")
    expect(rows.map((r) => r.kind)).toEqual(["tag", "tag"])
    expect(defaultRowIndex(rows, "Bug")).toBe(1)
  })

  it("is empty when there are no tags and nothing is typed", () => {
    expect(tagPickerRows([], "")).toEqual([])
    expect(defaultRowIndex([], "")).toBe(0)
  })
})
