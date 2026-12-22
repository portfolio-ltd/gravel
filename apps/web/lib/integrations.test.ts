import { describe, expect, it } from "vitest"
import { buildItems, filterItems, healthOf } from "./integrations"
import type { DeployEnvironment, GitIntegration } from "@/types"

const gh: GitIntegration = {
  id: "g1", owner_id: "u", provider: "github", name: "Acme GitHub", base_url: null, default_branch: "main",
  is_active: true, has_token: true, created_at: "", updated_at: "",
}
const aws: DeployEnvironment = {
  id: "d1", owner_id: "u", project_id: null, name: "production", provider: "aws", region: "us-east-1",
  is_active: true, has_config: false, created_at: "", updated_at: "",
}

describe("integrations catalog", () => {
  it("lists connections first, then providers not connected yet", () => {
    const connected = buildItems([gh], [])
    expect(connected.map((i) => i.type)).toEqual(["git"])
    const fresh = buildItems([], [])
    expect(fresh.some((i) => i.type === "available" && i.provider.id === "github")).toBe(true)
  })

  it("reports health from the stored credential and the active flag", () => {
    const [g, off] = buildItems([gh, { ...gh, id: "g2", is_active: false }], [])
    expect(healthOf(g)).toBe("connected")
    expect(healthOf(off)).toBe("disabled")
    expect(healthOf(buildItems([{ ...gh, has_token: false }], [])[0])).toBe("incomplete")
  })

  it("still shows a deploy environment saved earlier, though none can be added now", () => {
    const items = buildItems([gh], [aws])
    expect(items.map((i) => i.type)).toEqual(["git", "deploy"])
    expect(items[1].provider.label).toBeTruthy()
  })

  it("filters by status and search", () => {
    const items = buildItems([gh], [])
    expect(filterItems(items, { status: "connected", category: "all", query: "" })).toHaveLength(1)
    expect(filterItems(items, { status: "available", category: "all", query: "" })).toHaveLength(0)
    expect(filterItems(items, { status: "all", category: "all", query: "acme" }).map((i) => i.key)).toEqual(["git:g1"])
  })
})
