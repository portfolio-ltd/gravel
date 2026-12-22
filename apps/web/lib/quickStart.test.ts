import { describe, expect, it } from "vitest"
import { formatBytes, projectNameFor, repoUrlOf } from "./quickStart"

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

  it("formats file sizes", () => {
    expect(formatBytes(512)).toBe("512 B")
    expect(formatBytes(1536)).toBe("1.5 KB")
    expect(formatBytes(480 * 1024)).toBe("480 KB")
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB")
  })
})
