"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { FileText, Plus, MessageSquare } from "lucide-react"
import { usePRDs } from "@/hooks/usePRDs"
import PRDImportButton from "@/components/PRDImportButton"
import TagChip from "@/components/TagChip"
import { Button } from "@/components/ui/button"
import { PRD_STATUSES, PRD_STATUS_LABELS } from "@/lib/labels"
import { cn, formatRelativeTime } from "@/lib/utils"
import type { PRDStatus } from "@/types"
import { HelpHint } from "@/components/ui/tooltip"

const STATUS_COLORS: Record<PRDStatus, string> = {
  draft: "bg-slate-100 text-slate-600",
  in_review: "bg-amber-100 text-amber-700",
  approved: "bg-emerald-100 text-emerald-700",
  converted: "bg-blue-100 text-blue-700",
  archived: "bg-slate-100 text-slate-400",
}

const FILTERS: (PRDStatus | "")[] = ["", ...PRD_STATUSES]

export default function PRDsPage() {
  const router = useRouter()
  const [statusFilter, setStatusFilter] = useState<PRDStatus | "">("")
  const { data: prds, isLoading } = usePRDs(statusFilter)

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-primary" />
            <h1 className="text-xl font-bold inline-flex items-center gap-1.5">PRDs<HelpHint term="prd" side="bottom" /></h1>
          </div>
          <div className="flex items-center gap-2">
            <PRDImportButton size="sm" variant="outline" onImported={(prd) => router.push(`/prds/view?id=${prd.id}`)}>Add a file</PRDImportButton>
            <Button size="sm" onClick={() => router.push("/prds/new")}>
              <Plus className="w-3.5 h-3.5" /> New PRD
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 mb-5 flex-wrap">
          {FILTERS.map((f) => (
            <button
              key={f || "all"}
              onClick={() => setStatusFilter(f)}
              className={cn(
                "text-xs px-3 py-1.5 rounded-full border transition-colors",
                statusFilter === f ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"
              )}
            >
              {f ? PRD_STATUS_LABELS[f] : "All"}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="text-sm text-muted-foreground">Loading PRDs…</div>
        ) : prds && prds.length > 0 ? (
          <div className="space-y-3">
            {prds.map((prd) => (
              <Link
                key={prd.id}
                href={`/prds/view?id=${prd.id}`}
                className="block bg-background rounded-xl border p-4 hover:shadow-sm transition-all"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm">{prd.title}</span>
                  <span className={cn("text-[10px] font-medium px-2 py-0.5 rounded-full", STATUS_COLORS[prd.status])}>
                    {PRD_STATUS_LABELS[prd.status]}
                  </span>
                  {prd.tags.map((t) => <TagChip key={t.id} tag={t} size="xs" />)}
                </div>
                {prd.summary && (
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{prd.summary}</p>
                )}
                <div className="flex items-center gap-3 mt-2 text-[10px] text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <MessageSquare className="w-3 h-3" /> {prd.comment_count}
                  </span>
                  <span>updated {formatRelativeTime(prd.updated_at)}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
              <FileText className="w-8 h-8 text-muted-foreground" />
            </div>
            <h2 className="font-semibold mb-1">No PRDs yet</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Write requirements or add a file (PDF, Markdown or plain text), refine them in the chat, then turn them into tasks.
            </p>
            <Button size="sm" onClick={() => router.push("/prds/new")}>
              <Plus className="w-3.5 h-3.5" /> Create PRD
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
