/**
 * Keeping an open task panel current.
 *
 * The panel listens on the project's socket; as a fallback it re-reads the
 * task's runs every few seconds while one is queued or being worked on, so
 * progress never looks frozen when a socket message is missed.
 */
import type { TaskRun } from "@/types"

/** How often the runs are re-read while one is active. */
export const RUNS_POLL_MS = 4000

type RunProgress = Pick<TaskRun, "id" | "outcome" | "completed_at" | "claimed_at" | "approval_required" | "approved_at">

/** Queued or being worked on: the run has not reported an outcome yet. */
export function isRunActive(run: Pick<TaskRun, "outcome" | "completed_at">): boolean {
  return !run.outcome && !run.completed_at
}

export function hasActiveRun(runs: readonly Pick<TaskRun, "outcome" | "completed_at">[] | null | undefined): boolean {
  return !!runs && runs.some(isRunActive)
}

/** The refetch interval for a task's runs: a few seconds while one is active, otherwise no polling. */
export function runsPollInterval(runs: readonly Pick<TaskRun, "outcome" | "completed_at">[] | null | undefined): number | false {
  return hasActiveRun(runs) ? RUNS_POLL_MS : false
}

/**
 * A string that changes when a run is added, claimed, finished or approved, and
 * stays the same when only its log grows. The panel compares it between reads to
 * know when the task itself (stage, status, documents, questions) may have moved.
 */
export function runsSignature(runs: readonly RunProgress[] | null | undefined): string {
  return (runs ?? [])
    .map((r) => [
      r.id,
      r.claimed_at ? "claimed" : "queued",
      r.outcome ?? (r.completed_at ? "ended" : "open"),
      r.approval_required ? (r.approved_at ? "approved" : "waiting") : "-",
    ].join(":"))
    .join("|")
}
