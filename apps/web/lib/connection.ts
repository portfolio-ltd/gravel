/**
 * Where the app's local API listens and the token that opens it.
 *
 * In the desktop app the shell injects both as `window.gravel` (apps/desktop/preload.js).
 * Running the web app on its own during development falls back to NEXT_PUBLIC_API_URL
 * and an API started without a token.
 */
declare global {
  interface Window {
    gravel?: { apiUrl: string; token: string; platform?: string; version?: string }
  }
}

const DEV_API = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:47810"

export function apiBase(): string {
  return (typeof window !== "undefined" && window.gravel?.apiUrl) || DEV_API
}

export function apiToken(): string {
  return (typeof window !== "undefined" && window.gravel?.token) || ""
}

export function authHeaders(): Record<string, string> {
  const token = apiToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}
