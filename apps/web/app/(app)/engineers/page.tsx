"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Bot, Loader2, X } from "lucide-react"
import { toast } from "sonner"
import { useEngineers, useUpdateEngineer } from "@/hooks/useEngineers"
import { useMeta } from "@/hooks/useSdlc"
import EngineerCard from "@/components/EngineerCard"
import { Button } from "@/components/ui/button"
import type { Engineer, EngineerUpdate } from "@/types"
import { HelpHint } from "@/components/ui/tooltip"
import { errorText, PROVIDERS } from "@/lib/labels"

const TEMPLATES = [
  { value: "frontend", label: "Frontend" },
  { value: "backend", label: "Backend" },
  { value: "fullstack", label: "Full-stack" },
]

function EngineerDialog({
  initial,
  onClose,
  onSave,
  saving,
}: {
  initial: Engineer
  onClose: () => void
  onSave: (data: EngineerUpdate) => void
  saving: boolean
}) {
  const [name, setName] = useState(initial.name)
  const [template, setTemplate] = useState(initial.template)
  const [skills, setSkills] = useState(initial.skills_markdown ?? "")
  const { data: meta } = useMeta()
  const [provider, setProvider] = useState(initial.model_provider)
  const [modelName, setModelName] = useState(initial.model_name)
  const providerModels = (meta?.models ?? []).filter((m) => m.provider === provider)


  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div className="bg-background rounded-2xl shadow-xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b">
          <h2 className="font-bold text-base">Edit engineer</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1.5">Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="This computer"
              className="w-full text-sm px-3 py-2 rounded-lg border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1.5">Template</label>
            <div className="grid grid-cols-3 gap-2">
              {TEMPLATES.map((t) => (
                <button
                  key={t.value}
                  onClick={() => setTemplate(t.value)}
                  className={`text-xs rounded-lg border px-3 py-2 font-medium transition-colors ${
                    template === t.value ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1.5">Model provider</label>
              <select
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value)
                  setModelName("")  // a model of the old provider makes no sense for the new one
                }}
                className="w-full text-sm px-3 py-2 rounded-lg border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {PROVIDERS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1.5">Model</label>
              <input
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                list="engineer-models"
                aria-label="Model"
                placeholder="The project's model"
                className="w-full text-sm px-3 py-2 rounded-lg border bg-background focus:outline-none focus:ring-1 focus:ring-primary font-mono"
              />
              <datalist id="engineer-models">
                {providerModels.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </datalist>
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1.5">Skills (markdown)</label>
            <textarea
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
              rows={4}
              className="w-full text-sm px-3 py-2 rounded-lg border bg-background focus:outline-none focus:ring-1 focus:ring-primary resize-none font-mono"
            />
          </div>
        </div>
        <div className="px-5 pb-5 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            size="sm"
            onClick={() => onSave({ name, template, skills_markdown: skills, model_provider: provider, model_name: modelName.trim() })}
            disabled={saving || !name.trim()}
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save changes
          </Button>
        </div>
      </div>
    </div>
  )
}

export default function EngineersPage() {
  const { data: engineers, isLoading } = useEngineers()
  const updateEngineer = useUpdateEngineer()
  const router = useRouter()
  const [editTarget, setEditTarget] = useState<Engineer | null>(null)

  function handleEdit(data: EngineerUpdate) {
    if (!editTarget) return
    updateEngineer.mutate({ id: editTarget.id, ...data }, {
      onSuccess: () => { setEditTarget(null); toast.success("Engineer saved") },
      // The dialog stays open with what was typed, so it can be corrected and saved again
      onError: (e) => toast.error(errorText(e, "Could not save the engineer")),
    })
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-primary" />
            <h1 className="text-xl font-bold inline-flex items-center gap-1.5">Engineers<HelpHint term="engineer" side="bottom" /></h1>
            {engineers && (
              <span className="text-xs text-muted-foreground bg-muted rounded-full px-2 py-0.5">
                {engineers.filter((e) => e.status === "running").length} running
              </span>
            )}
          </div>
          <Button size="sm" variant="outline" onClick={() => router.push("/settings?tab=engine")}>AI engine settings</Button>
        </div>

        {isLoading ? (
          <div className="text-sm text-muted-foreground">Loading engineers…</div>
        ) : engineers && engineers.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {engineers.map((eng) => (
              <EngineerCard key={eng.id} engineer={eng} onEdit={setEditTarget} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
              <Bot className="w-8 h-8 text-muted-foreground" />
            </div>
            <h2 className="font-semibold mb-1">No engineers yet</h2>
            <p className="max-w-sm text-sm text-muted-foreground mb-4">
              An engineer appears here when you choose Claude Code or Codex as your AI engine. With an API key, Gravel runs stages itself.
            </p>
            <Button size="sm" onClick={() => router.push("/settings?tab=engine")}>Choose an AI engine</Button>
          </div>
        )}
      </div>

      {editTarget && <EngineerDialog initial={editTarget} onClose={() => setEditTarget(null)} onSave={handleEdit} saving={updateEngineer.isPending} />}
    </div>
  )
}
