/**
 * Where the app's local API listens and the token that opens it.
 *
 * In the desktop app the shell injects the token as `window.gravel` before the page
 * loads (apps/desktop/src-tauri/src/lib.rs), and the UI is served by the API itself.
 * `next dev` during development uses NEXT_PUBLIC_API_URL and an API started without a token.
 */
declare global {
  interface Window {
    gravel?: {
      apiUrl: string
      token: string
      platform?: string
      version?: string
      /** "system": the shell starts the system's dictation when the page asks (lib/dictation.ts) */
      dictation?: string | null
    }
  }
}

/**
 * True inside the desktop app's window (the shell sets `window.gravel`), false in a plain
 * browser during development. The window has no JavaScript confirm panel, cancels
 * `<a download>` and returns null from `window.open`, so those paths branch on this.
 */
export function isDesktop(): boolean {
  return typeof window !== "undefined" && !!window.gravel
}

/** The desktop app serves this UI from the API itself, so the page's own origin is the API. */
export function apiBase(): string {
  if (typeof window === "undefined") return process.env.NEXT_PUBLIC_API_URL ?? ""
  return window.gravel?.apiUrl || process.env.NEXT_PUBLIC_API_URL || window.location.origin
}

export function apiToken(): string {
  return (typeof window !== "undefined" && window.gravel?.token) || ""
}

export function authHeaders(): Record<string, string> {
  const token = apiToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}
