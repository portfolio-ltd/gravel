import { describe, it, expect, vi } from "vitest"
import { hasActiveRun, isRunActive, RUNS_POLL_MS, runsPollInterval, runsSignature } from "./taskLive"
import { SharedPool } from "./ws"
import type { TaskRun } from "@/types"

type Run = Pick<TaskRun, "id" | "outcome" | "completed_at" | "claimed_at" | "approval_required" | "approved_at">

const run = (over: Partial<Run> = {}): Run => ({
  id: "r1",
  outcome: null,
  completed_at: null,
  claimed_at: null,
  approval_required: false,
  approved_at: null,
  ...over,
})

describe("isRunActive / hasActiveRun", () => {
  it("counts a queued run and a run being worked on as active", () => {
    expect(isRunActive(run())).toBe(true)
    expect(isRunActive(run({ claimed_at: "2026-12-25T10:00:00Z" }))).toBe(true)
  })

  it("does not count a run that reported an outcome or ended", () => {
    expect(isRunActive(run({ outcome: "build_complete", completed_at: "2026-12-25T10:05:00Z" }))).toBe(false)
    expect(isRunActive(run({ outcome: "needs_human_input" }))).toBe(false)
    expect(isRunActive(run({ completed_at: "2026-12-25T10:05:00Z" }))).toBe(false)
  })

  it("is false for no runs and for runs not loaded yet", () => {
    expect(hasActiveRun([])).toBe(false)
    expect(hasActiveRun(undefined)).toBe(false)
    expect(hasActiveRun(null)).toBe(false)
  })

  it("is true when any run in the list is active", () => {
    expect(hasActiveRun([run({ id: "new" }), run({ id: "old", outcome: "failed" })])).toBe(true)
    expect(hasActiveRun([run({ id: "a", outcome: "failed" }), run({ id: "b", outcome: "build_complete" })])).toBe(false)
  })
})

describe("runsPollInterval", () => {
  it("polls every few seconds while a run is active", () => {
    expect(runsPollInterval([run()])).toBe(RUNS_POLL_MS)
    expect(RUNS_POLL_MS).toBeGreaterThanOrEqual(2000)
    expect(RUNS_POLL_MS).toBeLessThanOrEqual(10000)
  })

  it("stops polling when nothing is active", () => {
    expect(runsPollInterval([run({ outcome: "build_complete" })])).toBe(false)
    expect(runsPollInterval([])).toBe(false)
    expect(runsPollInterval(undefined)).toBe(false)
  })

  it("stops for a run that waits for approval", () => {
    expect(runsPollInterval([run({ outcome: "build_complete", approval_required: true })])).toBe(false)
  })
})

describe("runsSignature", () => {
  it("is empty for no runs", () => {
    expect(runsSignature(undefined)).toBe("")
    expect(runsSignature([])).toBe("")
  })

  it("changes when a run is added, claimed, finished or approved", () => {
    const queued = runsSignature([run()])
    const claimed = runsSignature([run({ claimed_at: "2026-12-25T10:00:00Z" })])
    const finished = runsSignature([run({ claimed_at: "2026-12-25T10:00:00Z", outcome: "build_complete", approval_required: true })])
    const approved = runsSignature([run({
      claimed_at: "2026-12-25T10:00:00Z", outcome: "build_complete", approval_required: true, approved_at: "2026-12-25T10:09:00Z",
    })])
    const added = runsSignature([run({ id: "r2" }), run()])
    expect(new Set([queued, claimed, finished, approved, added]).size).toBe(5)
  })

  it("stays the same when only other fields of a run change", () => {
    const early = { ...run({ claimed_at: "2026-12-25T10:00:00Z" }), summary: null, last_heartbeat_at: "2026-12-25T10:00:05Z" }
    const later = { ...early, summary: "half way", last_heartbeat_at: "2026-12-25T10:03:00Z" }
    expect(runsSignature([early])).toBe(runsSignature([later]))
  })
})

describe("SharedPool", () => {
  function pool() {
    const open = vi.fn((key: string) => ({ key }))
    const close = vi.fn()
    return { open, close, shared: new SharedPool(open, close) }
  }

  it("opens once per key and hands every holder the same value", () => {
    const { open, shared } = pool()
    const a = shared.acquire("p1")
    const b = shared.acquire("p1")
    expect(a).toBe(b)
    expect(open).toHaveBeenCalledTimes(1)
    expect(shared.holders("p1")).toBe(2)
  })

  it("closes only when the last holder releases", () => {
    const { close, shared } = pool()
    const value = shared.acquire("p1")
    shared.acquire("p1")
    shared.release("p1")
    expect(close).not.toHaveBeenCalled()
    expect(shared.holders("p1")).toBe(1)
    shared.release("p1")
    expect(close).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledWith(value, "p1")
    expect(shared.holders("p1")).toBe(0)
  })

  it("keeps keys apart", () => {
    const { open, close, shared } = pool()
    const one = shared.acquire("p1")
    const two = shared.acquire("p2")
    expect(one).not.toBe(two)
    expect(open).toHaveBeenCalledTimes(2)
    shared.release("p1")
    expect(close).toHaveBeenCalledTimes(1)
    expect(shared.holders("p2")).toBe(1)
  })

  it("opens a fresh value after the key was closed", () => {
    const { open, shared } = pool()
    const first = shared.acquire("p1")
    shared.release("p1")
    const second = shared.acquire("p1")
    expect(second).not.toBe(first)
    expect(open).toHaveBeenCalledTimes(2)
  })

  it("ignores a release for a key nobody holds", () => {
    const { close, shared } = pool()
    shared.release("nope")
    shared.acquire("p1")
    shared.release("p1")
    shared.release("p1")
    expect(close).toHaveBeenCalledTimes(1)
  })
})
