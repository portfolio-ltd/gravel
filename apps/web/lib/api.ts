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
/** Fetches a file-like response with the launch token (an <a href> can't carry it) and hands
 *  it to the browser as a download. Only for a plain browser: the desktop window cancels
 *  anchor downloads, so exports there go through lib/downloads.ts. */
export async function apiDownload(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`${apiBase()}${path}`, {
    headers: authHeaders(),
  })
  if (!res.ok) {
    let detail = `Download failed (${res.status})`
    try { const b = await res.json(); if (typeof b.detail === "string") detail = b.detail } catch {}
    throw new ApiError(res.status, detail)
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
