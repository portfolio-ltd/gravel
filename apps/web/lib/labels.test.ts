import { describe, it, expect } from "vitest"
import { ApiError } from "@/types"
import {
  apiKeyChanges, errorText, hasAnyApiKey, isMaskedKey, KNOWLEDGE_KIND_KEYS, KNOWLEDGE_KIND_LABEL, OUTCOME_META,
  PRD_STATUS_LABELS, PRD_STATUSES, PROJECT_STATE_LABELS, PROJECT_STATES, projectStateMeta, PROVIDER_LABELS, PROVIDERS,
  providerLabel, ROLE_LABELS, roleLabel, STAGE_ROLE_KEYS, TASK_STATUS_LABELS, TASK_STATUSES, taskStatusLabel, waitingMeta,
} from "./labels"

describe("providers and keys", () => {
  it("lists the three providers with one label each", () => {
    expect(PROVIDERS.map((p) => p.key)).toEqual(["anthropic", "openai", "grok"])
    expect(PROVIDER_LABELS.grok).toBe("Grok (xAI)")
    expect(providerLabel("openai")).toBe("OpenAI")
    expect(providerLabel("something-else")).toBe("something-else")
  })
  it("knows when any key is saved", () => {
    expect(hasAnyApiKey(undefined)).toBe(false)
    expect(hasAnyApiKey({})).toBe(false)
    expect(hasAnyApiKey({ anthropic: null, openai: "", grok: null })).toBe(false)
    expect(hasAnyApiKey({ grok: "xai-••••1234" })).toBe(true)
  })
  it("tells a masked value from a typed one", () => {
    expect(isMaskedKey("sk-a••••wxyz")).toBe(true)
    expect(isMaskedKey("sk-ant-api03-real")).toBe(false)
    expect(isMaskedKey("")).toBe(false)
  })
  it("sends typed keys, an empty string for a removed key, and leaves the rest out", () => {
    expect(apiKeyChanges({ anthropic: " sk-new ", openai: "sk-p••••abcd", grok: "" })).toEqual({ anthropic: "sk-new" })
    expect(apiKeyChanges({ openai: "sk-p••••abcd" }, ["openai"])).toEqual({ openai: "" })
    expect(apiKeyChanges({ grok: "" }, new Set(["grok" as const]))).toEqual({ grok: "" })
    // Typing a new value after pressing Remove keeps the new value
    expect(apiKeyChanges({ openai: "sk-proj-new" }, ["openai"])).toEqual({ openai: "sk-proj-new" })
    expect(apiKeyChanges({})).toEqual({})
  })
})

describe("labels", () => {
  it("has one label per task status, in board order", () => {
    expect(TASK_STATUSES).toEqual(["pending", "in_progress", "qa", "done"])
    expect(TASK_STATUSES.map((s) => TASK_STATUS_LABELS[s])).toEqual(["Pending", "In progress", "QA", "Done"])
    expect(taskStatusLabel("in_progress")).toBe("In progress")
    expect(taskStatusLabel("archived")).toBe("archived")
  })
  it("labels each project state, and has nothing for a state it does not know", () => {
    expect(PROJECT_STATES.map((p) => p.state)).toEqual(["empty", "ready", "active", "done"])
    expect(PROJECT_STATES.map((p) => PROJECT_STATE_LABELS[p.state])).toEqual(["No tasks", "Not started", "In progress", "Done"])
    expect(PROJECT_STATES.every((p) => p.hint.length > 0 && p.tone.length > 0)).toBe(true)
    expect(projectStateMeta("active")?.label).toBe("In progress")
    expect(projectStateMeta("running")).toBeNull()
    expect(projectStateMeta(undefined)).toBeNull()
  })
  it("labels run outcomes, and anything else that waits as awaiting approval", () => {
    expect(OUTCOME_META.needs_human_input.label).toBe("Needs your input")
    expect(waitingMeta("needs_human_input").label).toBe("Needs your input")
    expect(waitingMeta("blocked").label).toBe("Blocked")
    expect(waitingMeta("failed").label).toBe("Failed")
    expect(waitingMeta("build_complete").label).toBe("Awaiting approval")
    expect(waitingMeta(null).label).toBe("Awaiting approval")
  })
  it("labels every stage role, knowledge kind and PRD status", () => {
    expect(STAGE_ROLE_KEYS.every((r) => ROLE_LABELS[r])).toBe(true)
    expect(roleLabel("verify")).toBe("Verify")
    expect(roleLabel("made-up")).toBe("made-up")
    expect(KNOWLEDGE_KIND_KEYS).toEqual(["decision", "pattern", "glossary", "runbook", "convention", "wiki"])
    expect(KNOWLEDGE_KIND_LABEL.glossary).toBe("Glossary term")
    expect(PRD_STATUSES.map((s) => PRD_STATUS_LABELS[s])).toEqual(["Draft", "In review", "Approved", "Converted", "Archived"])
  })
})

describe("errorText", () => {
  it("prefers the API's detail, then the error's message, then the fallback", () => {
    expect(errorText(new ApiError(409, "Open questions block this"), "x")).toBe("Open questions block this")
    expect(errorText(new Error("Network down"), "x")).toBe("Network down")
    expect(errorText("boom", "Could not save")).toBe("Could not save")
    expect(errorText(new ApiError(500, ""), "Could not save")).toBe("Could not save")
    expect(errorText(undefined)).toBe("Something went wrong")
  })
})
