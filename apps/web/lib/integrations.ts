/**
 * The integrations catalog: what GitHub is to Gravel, what Gravel does with
 * the token, and what engineers may do through it. Nothing here is aspirational.
 */
import type { GitIntegration, GitProvider } from "@/types"

export type Risk = "low" | "medium" | "high" | "never"

export interface Capability {
  key: string
  label: string
  risk: Risk
  note?: string
}

export interface ProviderInfo {
  id: GitProvider
  label: string
  /** Logo tile classes */
  color: string
  monogram: string
  blurb: string
  /** What Gravel does with it, in one or two sentences */
  usage: string
  capabilities: Capability[]
  tokenPlaceholder?: string
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "github", label: "GitHub", color: "bg-[#24292e] text-white", monogram: "GH",
    blurb: "Repositories, branches and pull requests for your engineers.",
    usage: "Gravel uses the token to import issues as tasks, post stage results back, and map private repositories. The runner clones, pushes and opens pull requests with the git and gh sign-in on this computer.",
    tokenPlaceholder: "ghp_…",
    capabilities: [
      { key: "repo:read", label: "Clone and read repositories", risk: "low" },
      { key: "issues:read", label: "Import issues as tasks", risk: "low" },
      { key: "branch:write", label: "Push a branch per task", risk: "medium" },
      { key: "pull_requests:write", label: "Open pull requests", risk: "medium" },
      { key: "merge", label: "Merge to the default branch", risk: "never", note: "People merge" },
    ],
  },
]

export const RISK_LABEL: Record<Risk, string> = {
  low: "Low risk",
  medium: "Medium",
  high: "High impact",
  never: "Never",
}

export function providerInfo(id: string): ProviderInfo {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]
}

/** One card on the page: a connection you have, or a provider you could connect. */
export type IntegrationItem =
  | { type: "git"; key: string; provider: ProviderInfo; row: GitIntegration }
  | { type: "available"; key: string; provider: ProviderInfo }

export type Health = "connected" | "disabled" | "incomplete"

export function healthOf(item: IntegrationItem): Health | null {
  if (item.type === "available") return null
  if (!item.row.is_active) return "disabled"
  return item.row.has_token ? "connected" : "incomplete"
}

export function buildItems(git: GitIntegration[]): IntegrationItem[] {
  const items: IntegrationItem[] = git.map((row) => ({ type: "git" as const, key: `git:${row.id}`, provider: providerInfo(row.provider), row }))
  const used = new Set(items.map((i) => i.provider.id))
  for (const p of PROVIDERS) if (!used.has(p.id)) items.push({ type: "available", key: `available:${p.id}`, provider: p })
  return items
}
