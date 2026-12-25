import { describe, expect, it } from "vitest"
import { anchorFor } from "./palette"

describe("anchorFor", () => {
  it("opens the search where the search box is", () => {
    expect(anchorFor({ left: 12, top: 56 }, 1360)).toEqual({ left: 12, top: 56, width: 520 })
  })

  it("stays inside the window when the box sits near the right edge", () => {
    expect(anchorFor({ left: 1100, top: 10 }, 1360)).toEqual({ left: 828, top: 10, width: 520 })
  })

  it("narrows in a small window and never starts above it", () => {
    expect(anchorFor({ left: 4, top: -20 }, 400)).toEqual({ left: 12, top: 8, width: 376 })
  })
})
