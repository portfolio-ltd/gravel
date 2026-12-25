import { describe, expect, it } from "vitest"
import { formatList, listFieldText, parseList, renameSubagent, sameList, subagentName } from "./harnessForm"

describe("parseList", () => {
  it("splits on commas and new lines, trims, and drops empty items", () => {
    expect(parseList("Read, Grep ,Glob\nBash")).toEqual(["Read", "Grep", "Glob", "Bash"])
    expect(parseList("Read,, Grep,")).toEqual(["Read", "Grep"])
  })
  it("answers null when nothing is listed", () => {
    expect(parseList("")).toBeNull()
    expect(parseList(" , \n ")).toBeNull()
  })
})

describe("formatList", () => {
  it("joins with a comma and a space", () => {
    expect(formatList(["Read", "Grep"])).toBe("Read, Grep")
    expect(formatList(null)).toBe("")
    expect(formatList(undefined)).toBe("")
    expect(formatList([])).toBe("")
  })
  it("round-trips through parseList", () => {
    expect(parseList(formatList(["Edit", "Write"]))).toEqual(["Edit", "Write"])
  })
})

describe("sameList", () => {
  it("compares items in order", () => {
    expect(sameList(["a", "b"], ["a", "b"])).toBe(true)
    expect(sameList(["a", "b"], ["b", "a"])).toBe(false)
    expect(sameList(["a"], ["a", "b"])).toBe(false)
  })
  it("treats null, undefined and an empty list as the same", () => {
    expect(sameList(null, [])).toBe(true)
    expect(sameList(undefined, null)).toBe(true)
    expect(sameList(null, ["a"])).toBe(false)
  })
})

describe("listFieldText", () => {
  it("keeps a trailing comma while the person is still typing", () => {
    // Typing "Read," parses to ["Read"]; the field must not lose the comma
    expect(listFieldText("Read,", ["Read"])).toBe("Read,")
    expect(listFieldText("Read, ", ["Read"])).toBe("Read, ")
    expect(listFieldText("Read,  Grep", ["Read", "Grep"])).toBe("Read,  Grep")
    expect(listFieldText(",", null)).toBe(",")
  })
  it("shows the list when it was changed from outside", () => {
    expect(listFieldText("Read,", ["Read", "Grep"])).toBe("Read, Grep")
    expect(listFieldText("Read, Grep", null)).toBe("")
    expect(listFieldText("", ["Bash"])).toBe("Bash")
  })
})

describe("subagentName", () => {
  it("keeps letters, digits, underscores and hyphens", () => {
    expect(subagentName("  test-runner_2 ")).toBe("test-runner_2")
    expect(subagentName("code reviewer!")).toBe("code-reviewer-")
    expect(subagentName("   ")).toBe("")
  })
})

describe("renameSubagent", () => {
  const agents = { explorer: 1, implementer: 2, reviewer: 3 }
  it("renames in place and keeps the order", () => {
    const next = renameSubagent(agents, "implementer", "builder")
    expect(next).toEqual({ explorer: 1, builder: 2, reviewer: 3 })
    expect(Object.keys(next!)).toEqual(["explorer", "builder", "reviewer"])
  })
  it("refuses a name another subagent already has", () => {
    expect(renameSubagent(agents, "implementer", "reviewer")).toBeNull()
    expect(agents).toEqual({ explorer: 1, implementer: 2, reviewer: 3 })
  })
  it("refuses an empty name and an unknown subagent", () => {
    expect(renameSubagent(agents, "implementer", "")).toBeNull()
    expect(renameSubagent(agents, "nobody", "builder")).toBeNull()
  })
  it("leaves the list alone when the name did not change", () => {
    expect(renameSubagent(agents, "reviewer", "reviewer")).toBe(agents)
  })
  it("is not fooled by names that exist on every object", () => {
    expect(renameSubagent(agents, "reviewer", "constructor")).toEqual({ explorer: 1, implementer: 2, constructor: 3 })
  })
})
