/** Update check and "What's new" (components/updates/Updates.tsx, GET /api/updates). */

export interface ReleaseInfo {
  version: string
  name: string
  /** The release notes, markdown */
  notes: string
  url: string
  published_at: string | null
  /** The file for this computer; null when the release has none for it */
  installer: { name: string; url: string; size: number; sha256: string | null } | null
}

export interface DownloadState {
  state: "idle" | "downloading" | "ready" | "failed"
  version?: string
  name?: string
  received?: number
  total?: number
  path?: string
  error?: string
}

export interface UpdateCheck {
  current: string
  latest: ReleaseInfo | null
  update_available: boolean
  /** Why GitHub could not be asked, when it could not */
  error: string | null
  download: DownloadState
}

export interface ReleaseNotes {
  version: string
  name: string | null
  notes: string | null
  url: string | null
}

/** The running app's version, from the desktop shell. Null in a browser during development. */
export function appVersion(): string | null {
  return (typeof window !== "undefined" && window.gravel?.version) || null
}

/** [0, 3, 0] for "0.3.0" or "v0.3.0"; null for anything else. */
export function parseVersion(text: string | null | undefined): [number, number, number] | null {
  const match = /^v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec((text ?? "").trim())
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

/** Negative, zero or positive as `a` is older than, the same as, or newer than `b`. Unreadable versions compare equal. */
export function compareVersions(a: string | null | undefined, b: string | null | undefined): number {
  const x = parseVersion(a), y = parseVersion(b)
  if (!x || !y) return 0
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

/** An install this old without a remembered version was updated from a build that did not remember one. */
const FRESH_ACCOUNT_MS = 10 * 60 * 1000

/**
 * What the app owes the person about the version it is now running:
 * "show" the release notes (it was just updated), "mark" the version as seen
 * without a popup (first run of a new install, or a downgrade), or "none".
 */
export function whatsNewDue(input: { current: string | null; lastSeen: string | null; accountAgeMs: number }): "show" | "mark" | "none" {
  const { current, lastSeen, accountAgeMs } = input
  if (!parseVersion(current)) return "none"
  if (lastSeen === current) return "none"
  if (!parseVersion(lastSeen)) return accountAgeMs > FRESH_ACCOUNT_MS ? "show" : "mark"
  return compareVersions(current, lastSeen) > 0 ? "show" : "mark"
}

/** How to put the downloaded installer in place, for the platform the shell reports. */
export function installSteps(platform: string | null | undefined): string[] {
  const p = (platform ?? "").toLowerCase()
  if (p.startsWith("mac") || p === "darwin") {
    return [
      "Quit Gravel.",
      "In the window that opens, drag Gravel onto Applications and choose Replace.",
      "Open Gravel again.",
    ]
  }
  if (p.startsWith("win")) return ["Quit Gravel.", "Run the installer from your Downloads folder.", "Open Gravel again."]
  return ["Quit Gravel.", "Install the file from your Downloads folder.", "Open Gravel again."]
}
