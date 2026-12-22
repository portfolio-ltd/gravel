/**
 * The integrations catalog: what each provider is, what Gravel actually does
 * with it today, and what engineers may do through it. Nothing here is
 * aspirational — "stored" providers are kept encrypted but not yet used by
 * Gravel's own automation.
 */
import type { DeployEnvironment, DeployProvider, GitIntegration, GitProvider } from "@/types"

export type IntegrationKind = "git" | "deploy"
export type IntegrationCategory = "Code" | "Cloud" | "Server"
export type Risk = "low" | "medium" | "high" | "never" | "stored"

export interface Capability {
  key: string
  label: string
  risk: Risk
  note?: string
}

export interface ProviderInfo {
  id: GitProvider | DeployProvider
  kind: IntegrationKind
  label: string
  category: IntegrationCategory
  /** Logo tile classes */
  color: string
  monogram: string
  blurb: string
  /** What Gravel does with it today, in one or two sentences */
  usage: string
  /** True when Gravel's own automation uses it; false = stored for later / for your agents */
  active: boolean
  capabilities: Capability[]
  tokenPlaceholder?: string
  needsBaseUrl?: boolean
  fields?: { key: string; label: string; placeholder: string; secret?: boolean }[]
}

const STORED: Capability[] = [
  { key: "stored", label: "Stored encrypted; no automatic use yet", risk: "stored" },
]

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "github", kind: "git", label: "GitHub", category: "Code", color: "bg-[#24292e] text-white", monogram: "GH",
    blurb: "Repositories, branches and pull requests for your engineers.",
    usage: "Gravel uses the token to import issues as tasks, post stage results back, and map private repositories. The runner clones, pushes and opens pull requests with the git and gh sign-in on this computer.",
    active: true, tokenPlaceholder: "ghp_…",
    capabilities: [
      { key: "repo:read", label: "Clone and read repositories", risk: "low" },
      { key: "issues:read", label: "Import issues as tasks", risk: "low" },
      { key: "branch:write", label: "Push a branch per task", risk: "medium" },
      { key: "pull_requests:write", label: "Open pull requests", risk: "medium" },
      { key: "merge", label: "Merge to the default branch", risk: "never", note: "People merge" },
    ],
  },
]

export const CATEGORIES: IntegrationCategory[] = ["Code"]

export const RISK_LABEL: Record<Risk, string> = {
  low: "Low risk",
  medium: "Medium",
  high: "High impact",
  never: "Never",
  stored: "Stored",
}

export function providerInfo(id: string): ProviderInfo {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]
}

/** One card on the page: a connection you have, or a provider you could connect. */
export type IntegrationItem =
  | { type: "git"; key: string; provider: ProviderInfo; row: GitIntegration }
  | { type: "deploy"; key: string; provider: ProviderInfo; row: DeployEnvironment }
  | { type: "available"; key: string; provider: ProviderInfo }

export type Health = "connected" | "disabled" | "incomplete"

export function healthOf(item: IntegrationItem): Health | null {
  if (item.type === "available") return null
  if (!item.row.is_active) return "disabled"
  const hasSecret = item.type === "git" ? item.row.has_token : item.row.has_config
  return hasSecret ? "connected" : "incomplete"
}

export function buildItems(git: GitIntegration[], deploy: DeployEnvironment[]): IntegrationItem[] {
  const items: IntegrationItem[] = [
    ...git.map((row) => ({ type: "git" as const, key: `git:${row.id}`, provider: providerInfo(row.provider), row })),
    ...deploy.map((row) => ({ type: "deploy" as const, key: `deploy:${row.id}`, provider: providerInfo(row.provider), row })),
  ]
  const used = new Set(items.map((i) => i.provider.id))
  for (const p of PROVIDERS) if (!used.has(p.id)) items.push({ type: "available", key: `available:${p.id}`, provider: p })
  return items
}

export function filterItems(items: IntegrationItem[], opts: {
  status: "all" | "connected" | "available"; category: IntegrationCategory | "all"; query: string
}): IntegrationItem[] {
  const q = opts.query.trim().toLowerCase()
  return items.filter((i) => {
    if (opts.status === "connected" && i.type === "available") return false
    if (opts.status === "available" && i.type !== "available") return false
    if (opts.category !== "all" && i.provider.category !== opts.category) return false
    if (!q) return true
    const name = i.type === "available" ? "" : i.row.name
    return [i.provider.label, i.provider.blurb, i.provider.category, name].some((s) => s.toLowerCase().includes(q))
  })
}
