"use client"

import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ArrowUpCircle, CheckCircle2, CircleAlert, Download, ExternalLink, FolderOpen, Loader2, Sparkles } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/contexts/AuthContext"
import { usePreferences } from "@/contexts/PreferencesContext"
import Markdown from "@/components/Markdown"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { apiFetch } from "@/lib/api"
import { formatBytes } from "@/lib/quickStart"
import { appVersion, installSteps, whatsNewDue, type ReleaseNotes, type UpdateCheck } from "@/lib/updates"

const OPEN_EVENT = "gravel:check-updates"
const SIX_HOURS = 6 * 60 * 60 * 1000

/** "Check for updates" from anywhere: asks again and shows the answer, whatever it is. */
export function openUpdates(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

function message(e: unknown, fallback: string) {
  return e instanceof Error ? e.message : fallback
}

/**
 * Two popups, one at a time:
 * - "What's new" once after the app was updated, with that version's release notes.
 * - "A new version is available" with its notes and an Upgrade button that
 *   downloads the installer, checks it, and opens it.
 *
 * Both ask GitHub's public release list through the API (services/updates.py)
 * and nothing else; with "Check for updates" off, neither asks at all.
 * `onBusy(true)` while one of them may still appear, so other startup popups wait.
 */
export default function Updates({ onBusy }: { onBusy?: (busy: boolean) => void }) {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { prefs, update } = usePreferences()
  const version = appVersion()
  const enabled = prefs.updateCheck !== false && user?.preferences?.updateCheck !== false
  const [manual, setManual] = useState(false)       // opened by "Check for updates"
  const [later, setLater] = useState(false)         // "Later": quiet until the app is opened again
  const [notesClosed, setNotesClosed] = useState(false)
  // Saved preferences arrive a moment after the account does; decide once they have had time to
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!user) return
    const timer = setTimeout(() => setReady(true), 700)
    return () => clearTimeout(timer)
  }, [user])

  const check = useQuery<UpdateCheck, Error>({
    queryKey: ["updates"],
    queryFn: () => apiFetch<UpdateCheck>(`/api/updates${version ? `?current=${encodeURIComponent(version)}` : ""}`),
    enabled: ready && (enabled || manual),
    retry: false,
    staleTime: SIX_HOURS,
    refetchInterval: (query) => (query.state.data?.download.state === "downloading" ? 1000 : SIX_HOURS),
  })

  useEffect(() => {
    const show = () => {
      setManual(true)
      setLater(false)
      qc.fetchQuery({
        queryKey: ["updates"], staleTime: 0,
        queryFn: () => apiFetch<UpdateCheck>(`/api/updates?refresh=true${version ? `&current=${encodeURIComponent(version)}` : ""}`),
      }).catch(() => { /* the dialog shows the error */ })
    }
    window.addEventListener(OPEN_EVENT, show)
    return () => window.removeEventListener(OPEN_EVENT, show)
  }, [qc, version])

  // ── What's new, once after an update ──
  const lastSeen = prefs.lastSeenVersion ?? (typeof user?.preferences?.lastSeenVersion === "string" ? user.preferences.lastSeenVersion : null)
  const due = ready && user
    ? whatsNewDue({ current: version, lastSeen, accountAgeMs: Date.now() - new Date(user.created_at).getTime() })
    : "none"
  const notes = useQuery<ReleaseNotes, Error>({
    queryKey: ["release-notes", version],
    queryFn: () => apiFetch<ReleaseNotes>(`/api/updates/notes?version=${encodeURIComponent(version ?? "")}`),
    enabled: due === "show" && enabled,
    retry: false,
    staleTime: Infinity,
  })
  const nothingToShow = due === "mark" || (due === "show" && (!enabled || (notes.isSuccess && !notes.data.notes)))
  useEffect(() => {
    // A new install, a build without release notes, or checks turned off: remember the version without a popup
    if (nothingToShow && version) update({ lastSeenVersion: version })
  }, [nothingToShow, version, update])
  const showNotes = due === "show" && enabled && !!notes.data?.notes && !notesClosed

  // ── A newer version ──
  const data = check.data
  const latest = data?.latest ?? null
  const offered = !!data?.update_available && !!latest && latest.version !== prefs.updateSkipped && !later
  const showUpdate = !showNotes && (manual || offered)

  // Other startup popups wait until it is clear whether one of these will show. Never longer than a few seconds.
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 12_000)
    return () => clearTimeout(timer)
  }, [])
  const deciding = !waited && (!ready || (enabled && (check.isPending || (due === "show" && notes.isPending))))
  const busy = deciding || showNotes || showUpdate
  const reported = useRef<boolean | null>(null)
  useEffect(() => {
    if (reported.current === busy) return
    reported.current = busy
    onBusy?.(busy)
  }, [busy, onBusy])

  const download = useMutation({
    mutationFn: () => apiFetch("/api/updates/download", { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["updates"] }),
    onError: (e) => toast.error(message(e, "Could not start the download")),
  })
  const open = useMutation({
    mutationFn: () => apiFetch("/api/updates/open", { method: "POST" }),
    onError: (e) => toast.error(message(e, "Could not open the installer")),
  })

  function closeNotes() {
    setNotesClosed(true)
    if (version) update({ lastSeenVersion: version })
  }
  function closeUpdate() {
    setManual(false)
    setLater(true)
  }

  if (showNotes && notes.data) {
    return (
      <Dialog open onOpenChange={(next) => { if (!next) closeNotes() }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5 text-left">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Sparkles className="h-[18px] w-[18px]" />
              </span>
              What&rsquo;s new in Gravel {notes.data.version}
            </DialogTitle>
            <DialogDescription className="text-left">Gravel was updated. Your projects and settings are as you left them.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[50vh] overflow-y-auto rounded-lg border bg-muted/30 px-4 py-3 text-sm">
            <Markdown>{notes.data.notes ?? ""}</Markdown>
          </div>
          <div className="flex items-center gap-2">
            {notes.data.url && (
              <a href={notes.data.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                <ExternalLink className="h-3 w-3" /> Release page
              </a>
            )}
            <Button type="button" size="sm" className="ml-auto" autoFocus onClick={closeNotes}>Got it</Button>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  if (!showUpdate) return null
  const state = data?.download ?? { state: "idle" as const }
  const forThis = !!latest && state.version === latest.version
  const downloading = forThis && state.state === "downloading"
  const downloaded = forThis && state.state === "ready"
  const failed = forThis && state.state === "failed"
  const available = !!data?.update_available && !!latest
  const platform = typeof window !== "undefined" ? window.gravel?.platform : undefined

  return (
    <Dialog open onOpenChange={(next) => { if (!next) closeUpdate() }}>
      <DialogContent className="max-w-lg">
        {available && latest ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2.5 text-left">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <ArrowUpCircle className="h-[18px] w-[18px]" />
                </span>
                Gravel {latest.version} is available
              </DialogTitle>
              <DialogDescription className="text-left">
                You have {data?.current}. Updating keeps your projects, settings and backups: they are in a separate folder from the app.
              </DialogDescription>
            </DialogHeader>
            {latest.notes && (
              <div className="max-h-[40vh] overflow-y-auto rounded-lg border bg-muted/30 px-4 py-3 text-sm">
                <Markdown>{latest.notes}</Markdown>
              </div>
            )}

            {downloading && (
              <div aria-live="polite">
                <div className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Downloading {formatBytes(state.received ?? 0)}{state.total ? ` of ${formatBytes(state.total)}` : ""}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${state.total ? Math.min(100, ((state.received ?? 0) / state.total) * 100) : 5}%` }} />
                </div>
              </div>
            )}
            {downloaded && (
              <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2.5 text-xs leading-relaxed" aria-live="polite">
                <p className="flex items-center gap-1.5 font-semibold text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Downloaded and checked: {state.name}
                </p>
                <ol className="mt-1.5 list-decimal space-y-0.5 pl-5">
                  {installSteps(platform).map((step) => <li key={step}>{step}</li>)}
                </ol>
              </div>
            )}
            {failed && (
              <p className="flex items-start gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">
                <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {state.error ?? "The download failed."}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <a href={latest.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                <ExternalLink className="h-3 w-3" /> Release page
              </a>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {!downloading && !downloaded && (
                  <Button type="button" size="sm" variant="ghost"
                    onClick={() => { update({ updateSkipped: latest.version }); closeUpdate() }}>
                    Skip this version
                  </Button>
                )}
                {/* Keyboard focus starts on the button that moves the update forward, never on Skip:
                    Enter in a window that has just opened must not dismiss the version for good.
                    The keys make each one a new element, so it takes focus when it appears. */}
                <Button type="button" size="sm" variant="outline" autoFocus={!downloaded && !latest.installer} onClick={closeUpdate}>
                  {downloaded ? "Close" : "Later"}
                </Button>
                {downloaded ? (
                  <Button key="open" type="button" size="sm" autoFocus onClick={() => open.mutate()} disabled={open.isPending}>
                    <FolderOpen className="h-3.5 w-3.5" /> Open installer
                  </Button>
                ) : latest.installer ? (
                  <Button key="upgrade" type="button" size="sm" autoFocus onClick={() => download.mutate()} disabled={downloading || download.isPending}>
                    {downloading || download.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    {failed ? "Try again" : "Upgrade"}
                  </Button>
                ) : (
                  <a href={latest.url} target="_blank" rel="noopener noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                    <ExternalLink className="h-3.5 w-3.5" /> Get it from the release page
                  </a>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2.5 text-left">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  {check.isFetching ? <Loader2 className="h-[18px] w-[18px] animate-spin" />
                    : data?.error || check.error ? <CircleAlert className="h-[18px] w-[18px]" /> : <CheckCircle2 className="h-[18px] w-[18px]" />}
                </span>
                {check.isFetching ? "Checking for updates…" : data?.error || check.error ? "Could not check for updates" : "Gravel is up to date"}
              </DialogTitle>
              <DialogDescription className="text-left">
                {check.isFetching ? "Asking GitHub for the newest release."
                  : data?.error ?? check.error?.message ?? `You have ${data?.current ?? version ?? "the newest version"}, the newest version.`}
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end">
              <Button type="button" size="sm" autoFocus onClick={closeUpdate}>Close</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
