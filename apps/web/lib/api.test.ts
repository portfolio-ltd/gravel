import { describe, it, expect, vi, afterEach } from "vitest"
import { apiFetch } from "./api"
import { ApiError } from "@/types"

const realFetch = global.fetch
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

describe("apiFetch", () => {
  afterEach(() => {
    global.fetch = realFetch
    delete (globalThis as { window?: unknown }).window
  })

  it("calls the local API the desktop shell points at, with its token", async () => {
    ;(globalThis as { window?: unknown }).window = { gravel: { apiUrl: "http://127.0.0.1:5123", token: "t0k" } }
    const mock = vi.fn().mockResolvedValue(json({ ok: true }))
    global.fetch = mock as unknown as typeof fetch
    expect(await apiFetch<{ ok: boolean }>("/api/projects")).toEqual({ ok: true })
    const [url, init] = mock.mock.calls[0]
    expect(url).toBe("http://127.0.0.1:5123/api/projects")
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer t0k")
  })

  it("sends no Authorization header without a token (development)", async () => {
    const mock = vi.fn().mockResolvedValue(json({}))
    global.fetch = mock as unknown as typeof fetch
    await apiFetch("/api/projects")
    expect((mock.mock.calls[0][1].headers as Record<string, string>).Authorization).toBeUndefined()
  })

  it("throws ApiError with the server detail", async () => {
    global.fetch = vi.fn().mockResolvedValue(json({ detail: "Nope" }, 403)) as unknown as typeof fetch
    await expect(apiFetch("/api/forbidden")).rejects.toMatchObject({ status: 403, detail: "Nope" })
    await expect(apiFetch("/api/forbidden")).rejects.toBeInstanceOf(ApiError)
  })

  it("returns undefined for 204", async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 })) as unknown as typeof fetch
    expect(await apiFetch("/api/x", { method: "DELETE" })).toBeUndefined()
  })
})
