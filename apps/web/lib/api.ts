"use client"

import { ApiError } from "@/types"
import { apiBase, authHeaders } from "./connection"

export async function apiFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...(init.headers as object ?? {}),
    ...authHeaders(),
  }
  const res = await fetch(`${apiBase()}${path}`, { ...init, headers })

  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = body.detail ?? detail
    } catch {}
    throw new ApiError(res.status, detail)
  }

  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

// ── Multipart (file upload) ───────────────────────────────────────────────────
export async function apiUpload<T = unknown>(path: string, formData: FormData): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  })
  if (!res.ok) {
    let detail = res.statusText
    try { const b = await res.json(); detail = b.detail ?? detail } catch {}
    throw new ApiError(res.status, detail)
  }
  return res.json() as Promise<T>
}

// ── Authenticated downloads (blob responses) ──────────────────────────────────
/** Fetches a file-like response with the session headers (an <a href> can't carry them)
 *  and hands it to the browser as a download. */
export async function apiDownload(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`${apiBase()}${path}`, {
    headers: authHeaders(),
  })
  if (!res.ok) throw new ApiError(res.status, res.status === 401 ? "Session expired — reload and try again" : `Download failed (${res.status})`)
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
