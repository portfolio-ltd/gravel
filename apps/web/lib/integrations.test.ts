import { describe, expect, it } from "vitest"
import { buildItems, healthOf } from "./integrations"
import type { GitIntegration } from "@/types"

const gh: GitIntegration = {
  id: "g1", owner_id: "u", provider: "github", name: "Acme GitHub", base_url: null, default_branch: "main",
  is_active: true, has_token: true, created_at: "", updated_at: "",
}

describe("integrations catalog", () => {
  it("lists connections, and GitHub as available until it is connected", () => {
    expect(buildItems([gh]).map((i) => i.type)).toEqual(["git"])
    expect(buildItems([]).map((i) => i.key)).toEqual(["available:github"])
  })

  it("reports health from the stored token and the active flag", () => {
    const [g, off] = buildItems([gh, { ...gh, id: "g2", is_active: false }])
    expect(healthOf(g)).toBe("connected")
    expect(healthOf(off)).toBe("disabled")
    expect(healthOf(buildItems([{ ...gh, has_token: false }])[0])).toBe("incomplete")
  })
})
