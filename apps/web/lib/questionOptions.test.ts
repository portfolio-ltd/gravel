import { describe, expect, it } from "vitest"
import { pickedOption } from "./questionOptions"

const OPTIONS = ["On-device only", "Cloud", "Cloud with opt-in"]

describe("pickedOption", () => {
  it("matches an answer that is exactly an option", () => {
    expect(pickedOption("On-device only", OPTIONS)).toBe("On-device only")
    expect(pickedOption("  Cloud  ", OPTIONS)).toBe("Cloud")
  })

  it("still matches when a note follows the option", () => {
    expect(pickedOption("On-device only, decided by Priya", OPTIONS)).toBe("On-device only")
    expect(pickedOption("Cloud (for now)", OPTIONS)).toBe("Cloud")
  })

  it("prefers the longest option", () => {
    expect(pickedOption("Cloud with opt-in", OPTIONS)).toBe("Cloud with opt-in")
  })

  it("does not match a longer word or a different answer", () => {
    expect(pickedOption("Cloudy", OPTIONS)).toBeNull()
    expect(pickedOption("A mix of both", OPTIONS)).toBeNull()
    expect(pickedOption("", OPTIONS)).toBeNull()
  })
})
