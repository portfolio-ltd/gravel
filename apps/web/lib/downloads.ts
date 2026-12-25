"use client"

/**
 * Getting a file or a link out of the app.
 *
 * The desktop window cancels `<a download>` and returns null from `window.open`,
 * so there the local service does the work: it saves exports into the person's
 * Downloads folder, opens evidence files with the computer's default app, and the
 * shell hands http(s) navigations to the system browser. A plain browser (during
 * development) keeps the usual blob download and new tab.
 */
import { toast } from "sonner"
import { ApiError } from "@/types"
import { apiDownload, apiFetch } from "./api"
import { apiBase, authHeaders, isDesktop } from "./connection"
import { errorText } from "./labels"

export type ExportKind = "knowledge" | "vault"

export interface SavedFile {
  name: string
  path: string
}

const BROWSER_EXPORT: Record<ExportKind, { path: string; fallbackName: string }> = {
  knowledge: { path: "/api/knowledge/export", fallbackName: "KNOWLEDGE.md" },
  vault: { path: "/api/knowledge/export/obsidian", fallbackName: "gravel-vault.zip" },
}

/**
 * Export KNOWLEDGE.md or the Obsidian vault. In the desktop app the file is
 * written to the Downloads folder and described in the result; in a browser the
 * browser downloads it and the result is null.
 */
export async function exportFile(kind: ExportKind, projectId?: string): Promise<SavedFile | null> {
  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""
  if (isDesktop()) {
    return apiFetch<SavedFile>(`/api/downloads/${kind}${qs}`, { method: "POST" })
  }
  const { path, fallbackName } = BROWSER_EXPORT[kind]
  await apiDownload(`${path}${qs}`, fallbackName)
  return null
}

/** Show a file saved by `exportFile` in Finder. */
export function revealDownload(name: string): Promise<void> {
  return apiFetch<void>("/api/downloads/reveal", { method: "POST", body: JSON.stringify({ name }) })
}

/** `exportFile`, then (in the desktop app) a toast naming the saved file with a "Show" action. */
export async function exportAndTell(kind: ExportKind, projectId?: string): Promise<void> {
  const saved = await exportFile(kind, projectId)
  if (!saved) return
  toast.success(`Saved to your Downloads folder as ${saved.name}`, {
    action: {
      label: "Show",
      onClick: () => { revealDownload(saved.name).catch((e) => toast.error(errorText(e, "Could not show the file"))) },
    },
  })
}

/**
 * Open an evidence file. The desktop app asks the local service to open it with
 * the computer's default app. A browser opens it in a new tab, or downloads it
 * when the tab is blocked: the app's own page is never replaced by the file.
 */
export async function openArtifact(artifactId: string, filename?: string): Promise<void> {
  if (isDesktop()) {
    const answer = await apiFetch<{ result?: "opened" | "shown" } | undefined>(`/api/artifacts/${artifactId}/open`, { method: "POST" })
    // A type that could run something is never opened: it is selected in its folder
    if (answer?.result === "shown") toast.info("That file type is not opened automatically. It is selected in its folder.")
    return
  }
  // Open the tab synchronously so popup blockers allow it, then fill it in
  const win = window.open("", "_blank")
  try {
    const res = await fetch(`${apiBase()}/api/artifacts/${artifactId}/download`, { headers: authHeaders() })
    if (!res.ok) throw new ApiError(res.status, res.status === 404 ? "File not found" : res.statusText)
    const url = URL.createObjectURL(await res.blob())
    if (win) {
      win.location.href = url
    } else {
      const a = document.createElement("a")
      a.href = url
      a.download = filename ?? "evidence"
      a.click()
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (err) {
    win?.close()
    throw err
  }
}

/**
 * Open a web address outside the app. Returns false when nothing was opened
 * (the desktop app only hands http and https addresses to the system browser).
 */
export function openExternal(url: string): boolean {
  if (isDesktop()) {
    if (!/^https?:\/\//i.test(url)) return false
    // The shell passes this navigation to the system browser and cancels it in the window
    window.location.href = url
    return true
  }
  window.open(url, "_blank", "noopener,noreferrer")
  return true
}
