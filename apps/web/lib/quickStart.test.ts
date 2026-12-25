import { describe, expect, it } from "vitest"
import { formatBytes, isFolderPath, projectNameFor, repoUrlOf, startFirstTask, type StartProgress } from "./quickStart"

describe("quickStart helpers", () => {
  it("normalizes repository input", () => {
    expect(repoUrlOf("acme/web-app")).toBe("https://github.com/acme/web-app")
    expect(repoUrlOf("github.com/acme/web-app/")).toBe("https://github.com/acme/web-app")
    expect(repoUrlOf("https://github.com/acme/web-app.git")).toBe("https://github.com/acme/web-app")
    expect(repoUrlOf("  ")).toBeUndefined()
  })

  it("names the project after the repository", () => {
    expect(projectNameFor("acme/web-app")).toBe("web-app")
    expect(projectNameFor("https://github.com/acme/site.io")).toBe("site")
    expect(projectNameFor("")).toBe("My first project")
  })

  it("takes a folder on this computer as it is typed", () => {
    expect(isFolderPath("/Users/me/code/web-app")).toBe(true)
    expect(isFolderPath("~/code/web-app")).toBe(true)
    expect(isFolderPath("C:\\code\\web-app")).toBe(true)
    expect(isFolderPath("acme/web-app")).toBe(false)
    expect(isFolderPath("https://github.com/acme/web-app")).toBe(false)
    expect(repoUrlOf(" /Users/me/code/web-app/ ")).toBe("/Users/me/code/web-app")
    expect(repoUrlOf("~/code/site.io")).toBe("~/code/site.io")
    expect(repoUrlOf("/")).toBe("/")
    expect(projectNameFor("/Users/me/code/web-app/")).toBe("web-app")
    expect(projectNameFor("~/code/site.io")).toBe("site.io")
    expect(projectNameFor("C:\\code\\web-app")).toBe("web-app")
  })

  it("formats file sizes", () => {
    expect(formatBytes(512)).toBe("512 B")
    expect(formatBytes(1536)).toBe("1.5 KB")
    expect(formatBytes(480 * 1024)).toBe("480 KB")
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB")
  })
})

describe("startFirstTask", () => {
  type P = { id: string }
  type T = { id: string }

  function harness(fail: { project?: number; task?: number; start?: number } = {}) {
    const calls = { project: 0, task: 0, start: 0 }
    let progress: StartProgress<P, T> = {}
    const step = <R,>(name: keyof typeof calls, value: () => R) => async () => {
      calls[name]++
      if ((fail[name] ?? 0) >= calls[name]) throw new Error(`${name} failed`)
      return value()
    }
    const press = () => startFirstTask<P, T>(progress, {
      createProject: step("project", () => ({ id: `p${calls.project}` })),
      createTask: step("task", () => ({ id: `t${calls.task}` })),
      startTask: step("start", () => undefined),
    }, (next) => { progress = next })
    return { calls, press, progress: () => progress }
  }

  it("creates the project, adds the task and starts it", async () => {
    const h = harness()
    await expect(h.press()).resolves.toEqual({ project: { id: "p1" }, task: { id: "t1" } })
    expect(h.calls).toEqual({ project: 1, task: 1, start: 1 })
  })

  it("creates nothing twice when the project call itself fails", async () => {
    const h = harness({ project: 1 })
    await expect(h.press()).rejects.toThrow("project failed")
    expect(h.progress()).toEqual({})
    await expect(h.press()).resolves.toEqual({ project: { id: "p2" }, task: { id: "t1" } })
  })

  it("reuses the project when adding the task failed", async () => {
    const h = harness({ task: 1 })
    await expect(h.press()).rejects.toThrow("task failed")
    expect(h.progress()).toEqual({ project: { id: "p1" } })
    await expect(h.press()).resolves.toEqual({ project: { id: "p1" }, task: { id: "t2" } })
    expect(h.calls.project).toBe(1)
  })

  it("reuses the project and the task when starting failed", async () => {
    const h = harness({ start: 2 })
    await expect(h.press()).rejects.toThrow("start failed")
    await expect(h.press()).rejects.toThrow("start failed")
    expect(h.progress()).toEqual({ project: { id: "p1" }, task: { id: "t1" } })
    await expect(h.press()).resolves.toEqual({ project: { id: "p1" }, task: { id: "t1" } })
    expect(h.calls).toEqual({ project: 1, task: 1, start: 3 })
  })

  it("takes “already started” as started on a retry, but not on the first try", async () => {
    const steps = {
      createProject: async () => ({ id: "p1" }),
      createTask: async () => ({ id: "t1" }),
      startTask: async () => { throw new Error("already started") },
      alreadyStarted: () => true,
    }
    await expect(startFirstTask<P, T>({}, steps, () => {})).rejects.toThrow("already started")
    await expect(startFirstTask<P, T>({ project: { id: "p1" }, task: { id: "t1" } }, steps, () => {}))
      .resolves.toEqual({ project: { id: "p1" }, task: { id: "t1" } })
  })
})
