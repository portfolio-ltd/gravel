import { describe, expect, it } from "vitest"
import { compareVersions, installSteps, parseVersion, whatsNewDue } from "./updates"

const MINUTE = 60_000

describe("versions", () => {
  it("reads three-part versions with or without a v", () => {
    expect(parseVersion("0.3.0")).toEqual([0, 3, 0])
    expect(parseVersion(" v1.10.2 ")).toEqual([1, 10, 2])
    expect(parseVersion("0.3")).toBeNull()
    expect(parseVersion("0.3.0-beta.1")).toBeNull()
    expect(parseVersion(null)).toBeNull()
  })

  it("compares them as numbers, not text", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0)
    expect(compareVersions("1.0.0", "0.99.99")).toBeGreaterThan(0)
    expect(compareVersions("0.3.0", "v0.3.0")).toBe(0)
    expect(compareVersions("0.2.9", "0.3.0")).toBeLessThan(0)
    expect(compareVersions("nightly", "0.3.0")).toBe(0)
  })
})

describe("whatsNewDue", () => {
  it("shows the notes after an update", () => {
    expect(whatsNewDue({ current: "0.4.0", lastSeen: "0.3.0", accountAgeMs: 90 * MINUTE })).toBe("show")
  })

  it("shows them once to an install that predates the feature", () => {
    expect(whatsNewDue({ current: "0.3.0", lastSeen: null, accountAgeMs: 3 * 24 * 60 * MINUTE })).toBe("show")
  })

  it("stays quiet on a new install, when nothing changed, and after a downgrade", () => {
    expect(whatsNewDue({ current: "0.3.0", lastSeen: null, accountAgeMs: MINUTE })).toBe("mark")
    expect(whatsNewDue({ current: "0.3.0", lastSeen: "0.3.0", accountAgeMs: 90 * MINUTE })).toBe("none")
    expect(whatsNewDue({ current: "0.3.0", lastSeen: "0.4.0", accountAgeMs: 90 * MINUTE })).toBe("mark")
  })

  it("does nothing outside the desktop app", () => {
    expect(whatsNewDue({ current: null, lastSeen: null, accountAgeMs: 90 * MINUTE })).toBe("none")
  })
})

describe("installSteps", () => {
  it("tells a Mac user to replace the app", () => {
    expect(installSteps("macos").join(" ")).toContain("Replace")
    expect(installSteps("darwin")).toHaveLength(3)
  })

  it("has steps for other systems too", () => {
    expect(installSteps("windows").join(" ")).toContain("installer")
    expect(installSteps(undefined)).toHaveLength(3)
  })
})
