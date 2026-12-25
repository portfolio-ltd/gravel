import { describe, it, expect } from "vitest"
import { isPrdFile, PRD_FILE_ACCEPT, PROJECT_TABS, projectTab } from "./projectPage"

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
})
