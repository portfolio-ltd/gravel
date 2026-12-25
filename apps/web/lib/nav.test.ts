import { describe, expect, it } from "vitest"
import { ALL_PAGES, NAV, SECTIONS, isItemActive, isMorePage, pageFor, sectionFor } from "./nav"

const sidebar = NAV.flatMap((group) => group.items)

describe("navigation", () => {
  it("keeps the sidebar short: four entries, three more behind More", () => {
    expect(NAV.filter((g) => !g.more).flatMap((g) => g.items).map((i) => i.label)).toEqual(["Home", "Projects", "Knowledge", "Settings"])
    expect(NAV.filter((g) => g.more).flatMap((g) => g.items).map((i) => i.label)).toEqual(["Board", "PRDs", "Workflows"])
  })

  it("lists every page once for search, and every page is reachable from a sidebar entry", () => {
    const hrefs = ALL_PAGES.map((p) => p.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    for (const page of ALL_PAGES) {
      expect(sidebar.filter((item) => isItemActive(page.href, item)).length, page.href).toBe(1)
    }
  })

  it("lights the entry a page belongs to", () => {
    const entry = (path: string) => sidebar.find((item) => isItemActive(path, item))?.label
    expect(entry("/loops")).toBe("Workflows")
    expect(entry("/harnesses/edit")).toBe("Workflows")
    expect(entry("/map")).toBe("Knowledge")
    expect(entry("/engineers")).toBe("Settings")
    expect(entry("/integrations")).toBe("Settings")
    expect(entry("/attention")).toBe("Home")
    expect(isMorePage("/harnesses")).toBe(true)
    expect(isMorePage("/engineers")).toBe(false)
  })

  it("shows a section's tabs on its own pages only", () => {
    expect(sectionFor("/loops")?.map((p) => p.label)).toEqual(["Workflows", "Loops", "Harnesses"])
    expect(sectionFor("/knowledge/")?.map((p) => p.label)).toEqual(["Knowledge", "Map"])
    expect(sectionFor("/settings")?.map((p) => p.label)).toEqual(["Settings", "Engineers", "GitHub"])
    expect(sectionFor("/workflows/edit")).toBeNull()
    expect(sectionFor("/home")).toBeNull()
    for (const section of SECTIONS) for (const page of section) expect(ALL_PAGES).toContain(page)
  })

  it("names the page for the top bar", () => {
    expect(pageFor("/integrations")?.label).toBe("GitHub")
    expect(pageFor("/knowledge/entry")?.label).toBe("Knowledge")
  })
})
