"use client"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { FileText, Trash2, ListPlus, Pencil, Check, X } from "lucide-react"
import { usePRD, useUpdatePRD, useDeletePRD } from "@/hooks/usePRDs"
import { useSetPRDTags } from "@/hooks/useTags"
import { usePRDTokenSummary, formatTokens } from "@/hooks/useTokens"
import Markdown from "@/components/Markdown"
import PRDChatPanel from "@/components/PRDChatPanel"
import PRDConvertDialog from "@/components/PRDConvertDialog"
import TagPicker from "@/components/TagPicker"
import { Button } from "@/components/ui/button"
import { useConfirm } from "@/components/ui/confirm"
import DictationButton from "@/components/ui/dictation-button"
import { EmptyState } from "@/components/ui/page"
import { appendTranscript } from "@/lib/dictation"
import { errorText, PRD_STATUSES, PRD_STATUS_LABELS } from "@/lib/labels"
import { toast } from "sonner"
import { ApiError, type PRDStatus } from "@/types"

function PRDDetailPageInner() {
  const prdId = useSearchParams().get("id") ?? ""
  const router = useRouter()
  const { data: prd, error, refetch } = usePRD(prdId)
  const updatePRD = useUpdatePRD()
  const deletePRD = useDeletePRD()
  const confirm = useConfirm()
  const setPRDTags = useSetPRDTags()
  const { data: tokens } = usePRDTokenSummary(prdId)
  const [editing, setEditing] = useState(false)
  const [draftBody, setDraftBody] = useState("")

  useEffect(() => {
    if (prd && !editing) setDraftBody(prd.body_markdown)
  }, [prd, editing])

  const [showConvert, setShowConvert] = useState(false)

  if (!prd) {
    // Still on its way (a retry clears the error while it runs)
    if (prdId && !error) return <div className="p-6 text-sm text-muted-foreground">Loading PRD…</div>
    // No id in the address, or the record is gone: nothing to wait for
    const missing = !prdId || (error instanceof ApiError && error.status === 404)
    return (
      <div className="p-6">
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={missing ? "PRD not found" : "This PRD could not be loaded"}
          description={missing ? "It may have been deleted." : errorText(error, "Something went wrong")}
          action={
            <div className="flex items-center gap-3">
              {!missing && <Button size="sm" variant="outline" onClick={() => refetch()}>Try again</Button>}
              <Link href="/prds" className="text-sm font-medium text-primary hover:underline">Back to PRDs</Link>
            </div>
          }
        />
      </div>
    )
  }
  const savedBody = prd.body_markdown
  const prdTitle = prd.title

  async function saveBody() {
    try {
      await updatePRD.mutateAsync({ id: prdId, body_markdown: draftBody })
      setEditing(false)
      toast.success("Saved")
    } catch (e) {
      toast.error(errorText(e, "Save failed"))
    }
  }

  /** Leave the editor and drop what was typed. */
  function cancelEdit() {
    setDraftBody(savedBody)
    setEditing(false)
  }

  /** Escape leaves the editor too, but asks first when there is something to lose. */
  async function onEditorKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Escape" || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (draftBody !== savedBody
      && !(await confirm({ title: "Discard your changes to the body?", confirmLabel: "Discard", destructive: true }))) return
    cancelEdit()
  }

  async function handleDelete() {
    const ok = await confirm({
      title: `Delete “${prdTitle}”?`,
      description: "The PRD and its AI chat are deleted. Tasks already made from it stay. This cannot be undone.",
      destructive: true,
    })
    if (!ok) return
    try {
      await deletePRD.mutateAsync(prdId)
      router.push("/prds")
    } catch (e) {
      toast.error(errorText(e, "Delete failed"))
    }
  }

  return (
    <div className="h-full flex flex-col p-6 overflow-hidden">
      <div className="flex items-start justify-between gap-3 mb-4 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary shrink-0" />
            <h1 className="text-xl font-bold truncate">{prd.title}</h1>
            <select
              value={prd.status}
              onChange={(e) => updatePRD.mutate({ id: prdId, status: e.target.value as PRDStatus })}
              className="text-xs px-2 py-1 rounded-lg border bg-background"
            >
              {PRD_STATUSES.map((s) => <option key={s} value={s}>{PRD_STATUS_LABELS[s]}</option>)}
            </select>
          </div>
          <button onClick={() => router.push("/prds")} className="text-xs text-muted-foreground hover:text-foreground">
            ← Back to PRDs
          </button>
          <div className="mt-2">
            <TagPicker
              selected={prd.tags}
              onChange={(tagIds) => setPRDTags.mutate({ prdId, tagIds })}
            />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {tokens && tokens.calls > 0 && (
            <span className="text-[10px] text-muted-foreground hidden sm:block">
              {formatTokens(tokens.tokens_in + tokens.tokens_out)} tok · ${tokens.cost_usd.toFixed(2)}
            </span>
          )}
          <Button size="sm" variant="outline" onClick={() => setShowConvert(true)} disabled={prd.status === "converted"}>
            <ListPlus className="w-3.5 h-3.5" /> Convert to tasks
          </Button>
          <button onClick={handleDelete} aria-label="Delete this PRD" className="p-2 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
        {/* Body */}
        <div className="flex flex-col border rounded-xl bg-background overflow-hidden">
          <div className="px-4 py-3 border-b flex items-center justify-between">
            <h2 className="text-sm font-semibold">Body</h2>
            {editing ? (
              <div className="flex items-center gap-2">
                <DictationButton size="sm" onText={(t) => setDraftBody((v) => appendTranscript(v, t))} />
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={cancelEdit} disabled={updatePRD.isPending}>
                  <X className="w-3 h-3" /> Cancel
                </Button>
                <Button size="sm" className="h-7 text-xs" onClick={saveBody} disabled={updatePRD.isPending}>
                  <Check className="w-3 h-3" /> Save
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEditing(true)}>
                <Pencil className="w-3 h-3" /> Edit
              </Button>
            )}
          </div>
          {editing ? (
            <textarea
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              onKeyDown={onEditorKeyDown}
              aria-label="PRD body (markdown)"
              autoFocus
              className="flex-1 p-4 text-sm font-mono resize-none focus:outline-none bg-background"
            />
          ) : (
            <div className="flex-1 p-4 overflow-y-auto">
              {prd.body_markdown.trim()
                ? <Markdown>{prd.body_markdown}</Markdown>
                : <p className="text-sm text-muted-foreground">Empty — use Edit or ask the AI chat to draft it.</p>}
            </div>
          )}
        </div>

        {/* Chat */}
        <PRDChatPanel prd={prd} />
      </div>

      {showConvert && <PRDConvertDialog prd={prd} onClose={() => setShowConvert(false)} />}
    </div>
  )
}

export default function PRDDetailPage() {
  return (
    <Suspense fallback={null}>
      <PRDDetailPageInner />
    </Suspense>
  )
}
