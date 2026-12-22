import { describe, expect, it } from "vitest"
import { projectNameFor, repoUrlOf } from "./quickStart"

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
})
