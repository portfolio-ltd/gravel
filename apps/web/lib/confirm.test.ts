import { describe, it, expect, vi } from "vitest"
import { ConfirmController, confirmLabelFor, initialFocus } from "./confirm"

describe("ConfirmController", () => {
  it("resolves true on confirm and false on cancel", async () => {
    const c = new ConfirmController()
    const yes = c.ask({ title: "Delete it?" })
    expect(c.request?.title).toBe("Delete it?")
    c.settle(true)
    await expect(yes).resolves.toBe(true)
    expect(c.request).toBeNull()

    const no = c.ask({ title: "Again?" })
    c.settle(false)
    await expect(no).resolves.toBe(false)
  })

  it("answers no to a question that a newer one replaces", async () => {
    const c = new ConfirmController()
    const first = c.ask({ title: "First" })
    const second = c.ask({ title: "Second" })
    await expect(first).resolves.toBe(false)
    expect(c.request?.title).toBe("Second")
    c.settle(true)
    await expect(second).resolves.toBe(true)
  })

  it("tells listeners when a question opens and closes, and stops after unsubscribe", () => {
    const c = new ConfirmController()
    const seen = vi.fn()
    const off = c.subscribe(seen)
    void c.ask({ title: "Q", destructive: true })
    expect(seen).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Q", destructive: true }))
    c.settle(false)
    expect(seen).toHaveBeenLastCalledWith(null)
    off()
    void c.ask({ title: "Later" })
    expect(seen).toHaveBeenCalledTimes(2)
  })

  it("ignores an answer when nothing is open", () => {
    const c = new ConfirmController()
    expect(() => c.settle(true)).not.toThrow()
    expect(c.request).toBeNull()
  })

  it("gives each question its own id", () => {
    const c = new ConfirmController()
    void c.ask({ title: "A" })
    const a = c.request!.id
    void c.ask({ title: "B" })
    expect(c.request!.id).not.toBe(a)
  })
})

describe("dialog defaults", () => {
  it("focuses Cancel first for destructive questions", () => {
    expect(initialFocus({ destructive: true })).toBe("cancel")
    expect(initialFocus({})).toBe("confirm")
  })
  it("names the confirming button", () => {
    expect(confirmLabelFor({ destructive: true })).toBe("Delete")
    expect(confirmLabelFor({})).toBe("Continue")
    expect(confirmLabelFor({ destructive: true, confirmLabel: "Restart" })).toBe("Restart")
  })
})
