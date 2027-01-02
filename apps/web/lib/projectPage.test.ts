import { describe, it, expect } from "vitest"
import { hasStarted, isPrdFile, nextStep, notPrdFileText, PRD_FILE_ACCEPT, PROJECT_TABS, projectTab, startableTasks } from "./projectPage"

describe("projectTab", () => {
  it("accepts each tab of the project page", () => {
    for (const tab of PROJECT_TABS) expect(projectTab(tab)).toBe(tab)
  })
  it("opens Tasks for anything else", () => {
    expect(projectTab(null)).toBe("tasks")
    expect(projectTab(undefined)).toBe("tasks")
    expect(projectTab("")).toBe("tasks")
    expect(projectTab("Code")).toBe("tasks")
    expect(projectTab("board")).toBe("tasks")
  })
})

describe("startableTasks", () => {
  const task = (id: string, status: string, depends_on: string[] = [], workflow_stage_id: string | null = null) =>
    ({ id, status, depends_on, workflow_stage_id })
  const ids = (tasks: ReturnType<typeof task>[]) => startableTasks(tasks).map((t) => t.id)
  it("takes pending tasks that wait for nothing", () => {
    expect(ids([])).toEqual([])
    expect(ids([task("a", "pending"), task("b", "in_progress"), task("c", "done")])).toEqual(["a"])
  })
  it("leaves out a task whose dependency is not done yet", () => {
    expect(ids([task("a", "in_progress"), task("b", "pending", ["a"])])).toEqual([])
    expect(ids([task("a", "done"), task("b", "pending", ["a"])])).toEqual(["b"])
  })
  it("does not hold a task back for a dependency that is not in the project", () => {
    expect(ids([task("b", "pending", ["gone"])])).toEqual(["b"])
    expect(startableTasks([{ id: "c", status: "pending", depends_on: null }])).toHaveLength(1)
  })
  it("includes a stopped task, which is pending again on its stage", () => {
    const stopped = task("a", "pending", [], "stage-1")
    expect(ids([stopped])).toEqual(["a"])
    expect(hasStarted(stopped)).toBe(true)
  })
  it("knows a task that never started", () => {
    expect(hasStarted(task("a", "pending"))).toBe(false)
    expect(hasStarted(task("a", "in_progress"))).toBe(true)
    expect(hasStarted(task("a", "done"))).toBe(true)
  })
})

describe("nextStep", () => {
  const at = (c: Partial<Parameters<typeof nextStep>[0]>) => nextStep({ total: 3, started: 0, done: 0, waiting: 0, unstarted: 0, ...c })
  it("asks for a first task in an empty project", () => {
    expect(at({ total: 0 })).toBe("add-task")
  })
  it("puts what waits for you first", () => {
    expect(at({ waiting: 1, unstarted: 2 })).toBe("answer")
  })
  it("says when every task is done", () => {
    expect(at({ started: 3, done: 3 })).toBe("all-done")
  })
  it("points at Run engineers while a task has never started", () => {
    expect(at({ unstarted: 3 })).toBe("start")
    expect(at({ started: 2, done: 1, unstarted: 1 })).toBe("start-more")
  })
  it("says the next task follows by itself in a project that keeps going", () => {
    expect(at({ started: 2, done: 1, unstarted: 1, keepGoing: true })).toBe("next-follows")
    // Nothing is in work, so nothing will finish and start the next one: Run engineers it is
    expect(at({ started: 1, done: 1, unstarted: 2, keepGoing: true })).toBe("start-more")
    expect(at({ unstarted: 3, keepGoing: true })).toBe("start")
  })
  it("otherwise the engineers are working", () => {
    expect(at({ started: 3, done: 1 })).toBe("working")
  })
})

describe("isPrdFile", () => {
  it("takes PDF, Markdown and plain text, whatever the case", () => {
    expect(isPrdFile("spec.pdf")).toBe(true)
    expect(isPrdFile("Product Requirements.MD")).toBe(true)
    expect(isPrdFile("notes.v2.txt")).toBe(true)
  })
  it("refuses the types the API refuses", () => {
    expect(isPrdFile("mockup.png")).toBe(false)
    expect(isPrdFile("photo.jpg")).toBe(false)
    expect(isPrdFile("design.fig")).toBe(false)
    expect(isPrdFile("spec.docx")).toBe(false)
    expect(isPrdFile("spec.pdf.zip")).toBe(false)
  })
  it("refuses a name with no extension or nothing before it", () => {
    expect(isPrdFile("README")).toBe(false)
    expect(isPrdFile("pdf")).toBe(false)
    expect(isPrdFile(".md")).toBe(false)
    expect(isPrdFile("")).toBe(false)
    expect(isPrdFile(null)).toBe(false)
  })
  it("matches the picker's filter", () => {
    expect(PRD_FILE_ACCEPT).toBe(".pdf,.md,.txt")
  })
  it("says which types it takes when a file is refused", () => {
    expect(notPrdFileText("mockup.png")).toBe("“mockup.png” is not a PDF, Markdown or plain text file (.pdf, .md, .txt).")
  })
})
