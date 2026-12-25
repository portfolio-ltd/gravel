import { describe, it, expect, vi, afterEach, beforeEach } from "vitest"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("sonner", () => ({ toast }))

import { isDesktop } from "./connection"
import { exportAndTell, exportFile, openArtifact, openExternal, revealDownload } from "./downloads"

const realFetch = global.fetch
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const g = globalThis as { window?: unknown; document?: unknown }

function desktop(extra: Record<string, unknown> = {}) {
  g.window = { gravel: { apiUrl: "http://127.0.0.1:5123", token: "t0k" }, location: { href: "http://127.0.0.1:5123/map", origin: "http://127.0.0.1:5123" }, ...extra }
}

beforeEach(() => { toast.success.mockClear(); toast.error.mockClear() })
afterEach(() => {
  global.fetch = realFetch
  delete g.window
  delete g.document
  vi.restoreAllMocks()
})

describe("isDesktop", () => {
  it("is true only when the shell injected window.gravel", () => {
    expect(isDesktop()).toBe(false)
    g.window = { location: { origin: "http://localhost:3000" } }
    expect(isDesktop()).toBe(false)
    desktop()
    expect(isDesktop()).toBe(true)
  })
})

describe("exports", () => {
  it("in the desktop app asks the local service to save the file, and never clicks an anchor", async () => {
    desktop()
    const createElement = vi.fn()
    g.document = { createElement }
    const mock = vi.fn().mockResolvedValue(json({ name: "KNOWLEDGE.md", path: "/Users/me/Downloads/KNOWLEDGE.md" }))
    global.fetch = mock as unknown as typeof fetch
    expect(await exportFile("knowledge")).toEqual({ name: "KNOWLEDGE.md", path: "/Users/me/Downloads/KNOWLEDGE.md" })
    const [url, init] = mock.mock.calls[0]
    expect(url).toBe("http://127.0.0.1:5123/api/downloads/knowledge")
    expect(init.method).toBe("POST")
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer t0k")
    expect(createElement).not.toHaveBeenCalled()
  })

  it("passes the project when the vault is scoped to one", async () => {
    desktop()
    const mock = vi.fn().mockResolvedValue(json({ name: "gravel-vault.zip", path: "/x/gravel-vault.zip" }))
    global.fetch = mock as unknown as typeof fetch
    await exportFile("vault", "p 1")
    expect(mock.mock.calls[0][0]).toBe("http://127.0.0.1:5123/api/downloads/vault?project_id=p%201")
  })

  it("toasts the saved name with a Show action that reveals the file", async () => {
    desktop()
    const mock = vi.fn()
      .mockResolvedValueOnce(json({ name: "gravel-vault (2).zip", path: "/x/gravel-vault (2).zip" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    global.fetch = mock as unknown as typeof fetch
    await exportAndTell("vault")
    expect(toast.success).toHaveBeenCalledTimes(1)
    const [message, options] = toast.success.mock.calls[0]
    expect(message).toBe("Saved to your Downloads folder as gravel-vault (2).zip")
    expect(options.action.label).toBe("Show")
    options.action.onClick()
    await Promise.resolve()
    const [url, init] = mock.mock.calls[1]
    expect(url).toBe("http://127.0.0.1:5123/api/downloads/reveal")
    expect(init.method).toBe("POST")
    expect(JSON.parse(init.body as string)).toEqual({ name: "gravel-vault (2).zip" })
  })

  it("reveal posts the file name", async () => {
    desktop()
    const mock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    global.fetch = mock as unknown as typeof fetch
    await revealDownload("KNOWLEDGE.md")
    expect(JSON.parse(mock.mock.calls[0][1].body as string)).toEqual({ name: "KNOWLEDGE.md" })
  })

  it("in a browser downloads the blob through an anchor and shows no toast", async () => {
    g.window = { location: { origin: "http://localhost:3000" } }
    const anchor = { href: "", download: "", click: vi.fn() }
    g.document = { createElement: vi.fn().mockReturnValue(anchor) }
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const mock = vi.fn().mockResolvedValue(new Response("# K", { status: 200, headers: { "content-disposition": 'attachment; filename="KNOWLEDGE.md"' } }))
    global.fetch = mock as unknown as typeof fetch
    await exportAndTell("knowledge")
    expect(mock.mock.calls[0][0]).toBe("http://localhost:3000/api/knowledge/export")
    expect(mock.mock.calls[0][1].method).toBeUndefined()
    expect(anchor.download).toBe("KNOWLEDGE.md")
    expect(anchor.click).toHaveBeenCalledTimes(1)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("reports a failed browser download with the service's own words", async () => {
    g.window = { location: { origin: "http://localhost:3000" } }
    global.fetch = vi.fn().mockResolvedValue(json({ detail: "Nothing to export" }, 404)) as unknown as typeof fetch
    await expect(exportFile("vault")).rejects.toMatchObject({ status: 404, detail: "Nothing to export" })
    global.fetch = vi.fn().mockResolvedValue(new Response("nope", { status: 401 })) as unknown as typeof fetch
    await expect(exportFile("vault")).rejects.toMatchObject({ detail: "Download failed (401)" })
  })
})

describe("openArtifact", () => {
  it("in the desktop app asks the local service to open the file and opens no window", async () => {
    const open = vi.fn()
    const assign = vi.fn()
    desktop({ open, location: { href: "http://127.0.0.1:5123/board", origin: "http://127.0.0.1:5123", assign } })
    const mock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    global.fetch = mock as unknown as typeof fetch
    await openArtifact("a1")
    expect(mock.mock.calls[0][0]).toBe("http://127.0.0.1:5123/api/artifacts/a1/open")
    expect(mock.mock.calls[0][1].method).toBe("POST")
    expect(open).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })

  it("in a browser fills the new tab with the blob", async () => {
    const tab = { location: { href: "" }, close: vi.fn() }
    const location = { href: "http://localhost:3000/board", origin: "http://localhost:3000", assign: vi.fn() }
    g.window = { open: vi.fn().mockReturnValue(tab), location }
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:evidence")
    global.fetch = vi.fn().mockResolvedValue(new Response("log", { status: 200 })) as unknown as typeof fetch
    await openArtifact("a2")
    expect(tab.location.href).toBe("blob:evidence")
    expect(location.assign).not.toHaveBeenCalled()
    expect(location.href).toBe("http://localhost:3000/board")
  })

  it("in a browser that blocks the tab downloads the file instead of replacing the app", async () => {
    const location = { href: "http://localhost:3000/board", origin: "http://localhost:3000", assign: vi.fn() }
    g.window = { open: vi.fn().mockReturnValue(null), location }
    const anchor = { href: "", download: "", click: vi.fn() }
    g.document = { createElement: vi.fn().mockReturnValue(anchor) }
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:evidence")
    global.fetch = vi.fn().mockResolvedValue(new Response("log", { status: 200 })) as unknown as typeof fetch
    await openArtifact("a3", "run.log")
    expect(anchor.download).toBe("run.log")
    expect(anchor.click).toHaveBeenCalledTimes(1)
    expect(location.assign).not.toHaveBeenCalled()
    expect(location.href).toBe("http://localhost:3000/board")
  })

  it("closes the tab and reports a missing file", async () => {
    const tab = { location: { href: "" }, close: vi.fn() }
    g.window = { open: vi.fn().mockReturnValue(tab), location: { origin: "http://localhost:3000" } }
    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 404 })) as unknown as typeof fetch
    await expect(openArtifact("gone")).rejects.toMatchObject({ status: 404, detail: "File not found" })
    expect(tab.close).toHaveBeenCalled()
  })
})

describe("openExternal", () => {
  it("in the desktop app navigates to http(s) addresses (the shell hands them to the system browser)", () => {
    const open = vi.fn()
    const location = { href: "http://127.0.0.1:5123/map", origin: "http://127.0.0.1:5123" }
    desktop({ open, location })
    expect(openExternal("https://example.com/spec")).toBe(true)
    expect(location.href).toBe("https://example.com/spec")
    expect(open).not.toHaveBeenCalled()
  })
  it("in the desktop app leaves the window alone for other schemes", () => {
    const location = { href: "http://127.0.0.1:5123/map", origin: "http://127.0.0.1:5123" }
    desktop({ location })
    expect(openExternal("file:///etc/passwd")).toBe(false)
    expect(openExternal("javascript:alert(1)")).toBe(false)
    expect(location.href).toBe("http://127.0.0.1:5123/map")
  })
  it("in a browser opens a new tab", () => {
    const open = vi.fn()
    g.window = { open, location: { href: "http://localhost:3000/map", origin: "http://localhost:3000" } }
    expect(openExternal("https://example.com")).toBe(true)
    expect(open).toHaveBeenCalledWith("https://example.com", "_blank", "noopener,noreferrer")
  })
})
