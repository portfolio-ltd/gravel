import { describe, expect, it } from "vitest"
import { formatBytes, isFolderPath, projectNameFor, repoUrlOf } from "./quickStart"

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
