/**
 * Labels, lists and small helpers that several screens share. One spelling per
 * label lives here; screens import it instead of keeping their own copy.
 */
import { ApiError } from "@/types"
import type {
  ApiKeysMasked, KnowledgeKind, ModelOption, PRDStatus, ProjectState, StageRoleKey, TaskRunOutcome, TaskStatus,
} from "@/types"

// ── AI providers (API keys) ──────────────────────────────────────────────────

export type ProviderKey = ModelOption["provider"]

export const PROVIDERS: readonly { key: ProviderKey; label: string; placeholder: string; url: string }[] = [
  { key: "anthropic", label: "Anthropic", placeholder: "sk-ant-api03-…", url: "https://console.anthropic.com/settings/keys" },
  { key: "openai", label: "OpenAI", placeholder: "sk-proj-…", url: "https://platform.openai.com/api-keys" },
  { key: "grok", label: "Grok (xAI)", placeholder: "xai-…", url: "https://console.x.ai" },
]

export const PROVIDER_LABELS = Object.fromEntries(PROVIDERS.map((p) => [p.key, p.label])) as Record<ProviderKey, string>

/** A provider's display name; an unknown provider is shown as it is stored. */
export function providerLabel(provider: string): string {
  return (PROVIDER_LABELS as Record<string, string>)[provider] ?? provider
}

/** True when at least one provider has a key saved (the API answers with masked values). */
export function hasAnyApiKey(keys: ApiKeysMasked | null | undefined): boolean {
  return !!keys && PROVIDERS.some((p) => !!keys[p.key])
}

/** The API masks a saved key with bullets; a value holding them was not typed by the person. */
export function isMaskedKey(value: string | null | undefined): boolean {
  return !!value && value.includes("••••")
}

/**
 * What to send to `PUT /api/users/me/api-keys` for the key form: a newly typed
 * value replaces the key, `""` removes it, and a provider left out is kept.
 */
export function apiKeyChanges(
  typed: Partial<Record<ProviderKey, string>>,
  removed: ReadonlySet<ProviderKey> | readonly ProviderKey[] = [],
): Partial<Record<ProviderKey, string>> {
  const gone = new Set(removed)
  const out: Partial<Record<ProviderKey, string>> = {}
  for (const { key } of PROVIDERS) {
    const value = (typed[key] ?? "").trim()
    if (value && !isMaskedKey(value)) out[key] = value
    else if (gone.has(key)) out[key] = ""
  }
  return out
}

// ── Tasks ────────────────────────────────────────────────────────────────────

export const TASK_STATUSES: readonly TaskStatus[] = ["pending", "in_progress", "qa", "done"]

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending: "Pending",
  in_progress: "In progress",
  qa: "QA",
  done: "Done",
}

/** The label for a status that may come from older data or another source. */
export function taskStatusLabel(status: string): string {
  return (TASK_STATUS_LABELS as Record<string, string>)[status] ?? status
}

// ── Project state ────────────────────────────────────────────────────────────

/** Where a project stands, as the API reads it off the project's tasks. */
export const PROJECT_STATES: readonly { state: ProjectState; label: string; hint: string; tone: string }[] = [
  { state: "empty", label: "No tasks", hint: "This project has no tasks yet.", tone: "bg-slate-100 text-slate-600" },
  { state: "ready", label: "Not started", hint: "It has tasks, and none of them has started.", tone: "bg-amber-100 text-amber-700" },
  { state: "active", label: "In progress", hint: "At least one task has started and not every task is done.", tone: "bg-blue-100 text-blue-700" },
  { state: "done", label: "Done", hint: "Every task is done.", tone: "bg-emerald-100 text-emerald-700" },
]

export const PROJECT_STATE_LABELS = Object.fromEntries(PROJECT_STATES.map((p) => [p.state, p.label])) as Record<ProjectState, string>

/** Label, hint and colour for a project's state; null for a value this build does not know. */
export function projectStateMeta(state: string | null | undefined): (typeof PROJECT_STATES)[number] | null {
  return PROJECT_STATES.find((p) => p.state === state) ?? null
}

// ── Run outcomes ─────────────────────────────────────────────────────────────

export const OUTCOME_META: Record<TaskRunOutcome, { label: string; tone: string }> = {
  grooming_complete: { label: "Groomed", tone: "bg-info/10 text-info" },
  build_complete: { label: "Completed", tone: "bg-success/10 text-success" },
  testing_complete: { label: "Tested", tone: "bg-success/10 text-success" },
  needs_human_input: { label: "Needs your input", tone: "bg-warning/15 text-warning" },
  blocked: { label: "Blocked", tone: "bg-destructive/10 text-destructive" },
  failed: { label: "Failed", tone: "bg-destructive/10 text-destructive" },
}

/** Outcomes that mean the run could not go on by itself; any other waiting run awaits approval. */
export const STUCK_OUTCOMES: readonly TaskRunOutcome[] = ["needs_human_input", "blocked", "failed"]

export const AWAITING_APPROVAL = { label: "Awaiting approval", tone: "bg-info/10 text-info" } as const

/** Label and colour for a run that waits for a person, from its outcome. */
export function waitingMeta(outcome: string | null | undefined): { label: string; tone: string } {
  return outcome && (STUCK_OUTCOMES as readonly string[]).includes(outcome)
    ? OUTCOME_META[outcome as TaskRunOutcome]
    : AWAITING_APPROVAL
}

// ── Stage roles ──────────────────────────────────────────────────────────────

export const STAGE_ROLE_KEYS: readonly StageRoleKey[] = ["analyze", "refine", "plan", "build", "review", "verify", "deploy", "custom"]

export const ROLE_LABELS: Record<StageRoleKey, string> = {
  analyze: "Analyze",
  refine: "Refine",
  plan: "Plan",
  build: "Build",
  review: "Review",
  verify: "Verify",
  deploy: "Deploy",
  custom: "Custom",
}

/** The label for a role key that may not be one this build knows. */
export function roleLabel(role: string): string {
  return (ROLE_LABELS as Record<string, string>)[role] ?? role
}

// ── Knowledge kinds ──────────────────────────────────────────────────────────

export const KNOWLEDGE_KINDS: readonly { key: KnowledgeKind; label: string; singular: string; hint: string }[] = [
  { key: "decision", label: "Decisions", singular: "Decision",
    hint: "Architecture decision records: what was decided, why, and what it rules out." },
  { key: "pattern", label: "Patterns", singular: "Pattern",
    hint: "Reusable implementation idioms engineers should follow." },
  { key: "glossary", label: "Glossary", singular: "Glossary term",
    hint: "Domain terms and their exact meaning." },
  { key: "runbook", label: "Runbooks", singular: "Runbook",
    hint: "Operational procedures: deploys, incidents, backfills." },
  { key: "convention", label: "Conventions", singular: "Convention",
    hint: "Coding, repository and review conventions." },
  { key: "wiki", label: "Wiki", singular: "Wiki page",
    hint: "Free-form pages — overviews, how-things-fit-together, onboarding. Link entries with [[double brackets]]." },
]

export const KNOWLEDGE_KIND_KEYS: readonly KnowledgeKind[] = KNOWLEDGE_KINDS.map((k) => k.key)

/** One entry of a kind: "Decision", "Glossary term", "Wiki page". */
export const KNOWLEDGE_KIND_LABEL = Object.fromEntries(KNOWLEDGE_KINDS.map((k) => [k.key, k.singular])) as Record<KnowledgeKind, string>

// ── PRDs ─────────────────────────────────────────────────────────────────────

export const PRD_STATUSES: readonly PRDStatus[] = ["draft", "in_review", "approved", "converted", "archived"]

export const PRD_STATUS_LABELS: Record<PRDStatus, string> = {
  draft: "Draft",
  in_review: "In review",
  approved: "Approved",
  converted: "Converted",
  archived: "Archived",
}

// ── Errors ───────────────────────────────────────────────────────────────────

/** The sentence to show for a failed request: the API's own detail when it sent one. */
export function errorText(err: unknown, fallback = "Something went wrong"): string {
  if (err instanceof ApiError) return err.detail || fallback
  if (err instanceof Error) return err.message || fallback
  return fallback
}
