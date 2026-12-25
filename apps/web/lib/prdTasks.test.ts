import { describe, expect, it } from "vitest"
import { ApiError, type TaskDraft } from "@/types"
import {
  convertPayload, createdText, draftFacts, draftProblemText, keptDrafts, keptRefs, manualDraft, manualRow, mergeDrafts,
  NO_ENGINE_TEXT, rowsFromDrafts, summaryText,
} from "./prdTasks"

function draft(ref: number, extra: Partial<TaskDraft> = {}): TaskDraft {
  return {
    ref, title: `Task ${ref}`, description: `What task ${ref} is about`, priority: "high", type: "feature",
    acceptance_criteria: ["It works", "It is tested"], depends_on: [], ...extra,
  }
}

describe("manualDraft", () => {
  it("is a title and nothing else", () => {
    expect(manualDraft("  Export invoices  ")).toEqual({
      ref: null, title: "Export invoices", description: "", priority: "medium", type: "feature",
      acceptance_criteria: [], depends_on: [],
    })
  })
})

describe("rows", () => {
  it("keeps every proposed draft to begin with, each under its own key", () => {
    const rows = rowsFromDrafts([draft(1), draft(2), draft(2)])
    expect(rows.map((r) => r.keep)).toEqual([true, true, true])
    expect(rows.map((r) => r.title)).toEqual(["Task 1", "Task 2", "Task 2"])
    expect(new Set(rows.map((r) => r.key)).size).toBe(3)
  })

  it("drafting again replaces the earlier drafts and keeps what was typed by hand", () => {
    const before = [...rowsFromDrafts([draft(1)]), manualRow("m1", "Write the docs"), manualRow("m2", "  ")]
    const after = mergeDrafts(before, [draft(1, { title: "New 1" }), draft(2)])
    expect(after.map((r) => r.title)).toEqual(["New 1", "Task 2", "Write the docs"])
  })
})

describe("keptDrafts and convertPayload", () => {
  it("sends the ticked rows unchanged apart from an edited title", () => {
    const rows = rowsFromDrafts([draft(1), draft(2, { depends_on: [1] }), draft(3)])
    rows[0].title = "  Renamed  "
    rows[2].keep = false
    expect(keptDrafts(rows)).toEqual([{ ...draft(1), title: "Renamed" }, draft(2, { depends_on: [1] })])
  })

  it("leaves out a row whose title was emptied", () => {
    const rows = [...rowsFromDrafts([draft(1)]), manualRow("m1", ""), manualRow("m2", "By hand")]
    rows[0].title = "   "
    expect(keptDrafts(rows)).toEqual([manualDraft("By hand")])
  })

  it("builds the convert body, each project once", () => {
    const rows = rowsFromDrafts([draft(1)])
    expect(convertPayload(new Set(["p1", "p2"]), rows)).toEqual({ project_ids: ["p1", "p2"], tasks: [draft(1)] })
    expect(convertPayload(["p1", "p1"], rows).project_ids).toEqual(["p1"])
  })

  it("keeps a dependency on a draft that was not kept: the API drops it", () => {
    const rows = rowsFromDrafts([draft(1), draft(2, { depends_on: [1] })])
    rows[0].keep = false
    expect(keptDrafts(rows)).toEqual([draft(2, { depends_on: [1] })])
    expect(keptRefs(rows)).toEqual(new Set([2]))
  })
})

describe("draftFacts", () => {
  it("names priority, type, criteria and what the draft waits for", () => {
    expect(draftFacts(draft(3, { depends_on: [1, 2] }))).toEqual(["high priority", "feature", "2 criteria", "waits for 2"])
    expect(draftFacts(draft(1, { priority: "low", type: "bug", acceptance_criteria: ["One"] }))).toEqual(["low priority", "bug", "1 criterion"])
    expect(draftFacts(draft(1, { acceptance_criteria: [] }))).toEqual(["high priority", "feature"])
  })
  it("counts only the kept drafts it waits for", () => {
    expect(draftFacts(draft(3, { depends_on: [1, 2] }), new Set([2, 3]))).toContain("waits for 1")
    expect(draftFacts(draft(3, { depends_on: [1] }), new Set([3])).some((f) => f.startsWith("waits"))).toBe(false)
  })
  it("says nothing about a title typed by hand", () => {
    expect(draftFacts(manualDraft("By hand"))).toEqual([])
  })
})

describe("summaryText", () => {
  it("says what is missing", () => {
    expect(summaryText(0, ["Web"])).toBe("Tick or type at least one task.")
    expect(summaryText(2, [])).toBe("Choose the project the tasks go into.")
  })
  it("says what Create does", () => {
    expect(summaryText(1, ["Web"])).toBe("1 task will be added to “Web”.")
    expect(summaryText(3, ["Web"])).toBe("3 tasks will be added to “Web”.")
    expect(summaryText(3, ["Web", "API"])).toBe("3 tasks will be added to each of 2 projects (6 in all).")
  })
  it("counts what was created", () => {
    expect(createdText(1)).toBe("1 task created")
    expect(createdText(6)).toBe("6 tasks created")
  })
})

describe("draftProblemText", () => {
  it("shows the API's sentence as it is", () => {
    expect(draftProblemText(new ApiError(400, "Drafting tasks needs an AI engine."))).toBe("Drafting tasks needs an AI engine.")
    expect(draftProblemText(new ApiError(502, "The model did not answer."))).toBe("The model did not answer.")
  })
  it("says the PRD is saved when it was just imported", () => {
    expect(draftProblemText(new ApiError(400, ""), true)).toBe(`Saved under PRDs. ${NO_ENGINE_TEXT}`)
    expect(draftProblemText(new ApiError(400, "Drafting tasks needs an AI engine."), true))
      .toBe("Saved under PRDs. Drafting tasks needs an AI engine.")
  })
  it("has a sentence for anything else", () => {
    expect(draftProblemText(new Error("Failed to fetch"))).toBe("Failed to fetch")
    expect(draftProblemText("boom")).toBe("The tasks could not be drafted.")
  })
})
