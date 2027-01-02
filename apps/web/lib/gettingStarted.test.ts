import { describe, expect, it } from "vitest"
import { gettingStartedSteps, type GettingStartedInput } from "./gettingStarted"

const FRESH: GettingStartedInput = {
  engineReady: false, engineName: "an API key", projects: 0, projectsWithCode: 0,
  tasks: 0, workStarted: false, taskFinished: false, waiting: 0,
}

function byId(input: Partial<GettingStartedInput>) {
  return Object.fromEntries(gettingStartedSteps({ ...FRESH, ...input }).map((s) => [s.id, s]))
}

describe("gettingStartedSteps", () => {
  it("starts with nothing done and a way into each first step", () => {
    const steps = gettingStartedSteps(FRESH)
    expect(steps.map((s) => s.id)).toEqual(["engine", "project", "code", "task", "finish"])
    expect(steps.every((s) => !s.done)).toBe(true)
    expect(steps.filter((s) => s.optional).map((s) => s.id)).toEqual(["code"])
    expect(byId({}).engine.href).toBe("/settings?tab=engine")
    expect(byId({}).project.href).toBe("/projects?new=1")
    // Nothing to open before a project exists
    expect(byId({}).task.href).toBeUndefined()
  })

  it("sends a first task to the box on Home, which is on the same page", () => {
    for (const input of [{}, { projects: 1 }]) {
      const task = byId(input).task
      expect(task.detail).toContain("the box at the top of Home, then press Start")
      expect(task.detail).not.toContain("Run engineers")
      expect(task.href).toBeUndefined()
    }
  })

  it("ticks steps off from what has happened", () => {
    const steps = byId({ engineReady: true, engineName: "Claude Code", projects: 1, projectsWithCode: 1, tasks: 1, workStarted: true })
    expect(steps.engine.done && steps.project.done && steps.code.done && steps.task.done).toBe(true)
    expect(steps.engine.detail).toContain("Claude Code")
    expect(steps.finish.done).toBe(false)
  })

  it("a task that was added but never run is not done yet", () => {
    const steps = byId({ projects: 1, tasks: 1 })
    expect(steps.task.done).toBe(false)
    expect(steps.task.detail).toContain("Run engineers")
    expect(steps.task.href).toBe("/projects")
  })

  it("points at what waits for the person", () => {
    const one = byId({ projects: 1, tasks: 1, workStarted: true, waiting: 1 }).finish
    expect(one.detail).toContain("1 task is waiting for you now.")
    expect(one.href).toBe("/attention")
    expect(byId({ waiting: 3 }).finish.detail).toContain("3 tasks are waiting")
    expect(byId({ taskFinished: true, waiting: 2 }).finish.done).toBe(true)
  })

  it("says when the chosen AI CLI is missing", () => {
    expect(byId({ engineName: "Codex" }).engine.detail).toContain("Codex was not found")
  })
})
