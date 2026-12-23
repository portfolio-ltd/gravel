"use client"

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { FolderOpen, HardDrive, Loader2, Save, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { usePreferences } from "@/contexts/PreferencesContext"
import { Button } from "@/components/ui/button"
import { Field, Input } from "@/components/ui/form"
import { SectionCard } from "@/components/ui/page"
import { apiFetch } from "@/lib/api"
import { formatBytes } from "@/lib/quickStart"
import { formatRelativeTime } from "@/lib/utils"

interface BackupInfo {
  data_dir: string
  backup_dir: string
  default_backup_dir: string
  keep: number
  backups: { name: string; size: number; created_at: string }[]
  last_backup_at: string | null
}

function message(e: unknown, fallback: string) {
  return e instanceof Error ? e.message : fallback
}

/** Where everything is kept, and the daily backups of it. */
export default function DataSettings() {
  const qc = useQueryClient()
  const { prefs, update } = usePreferences()
  const { data: info } = useQuery<BackupInfo>({ queryKey: ["backups"], queryFn: () => apiFetch("/api/backups") })
  const [folder, setFolder] = useState("")
  useEffect(() => { if (info) setFolder(info.backup_dir) }, [info])

  const reveal = useMutation({
    mutationFn: (which: "data" | "backups") => apiFetch("/api/backups/reveal", { method: "POST", body: JSON.stringify({ folder: which }) }),
    onError: (e) => toast.error(message(e, "Could not open the folder")),
  })
  const backUp = useMutation({
    mutationFn: () => apiFetch("/api/backups", { method: "POST" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["backups"] }); toast.success("Backup written") },
    onError: (e) => toast.error(message(e, "Backup failed")),
  })
  const saveFolder = useMutation({
    mutationFn: async (path: string) => {
      const checked = await apiFetch<{ path: string }>("/api/backups/check", { method: "POST", body: JSON.stringify({ path }) })
      const next = { ...prefs, backupDir: path.trim() ? checked.path : null, backupAsked: true }
      // Saved straight away (update() alone is debounced) so "Back up now" uses the new folder
      await apiFetch("/api/users/me/preferences", { method: "PUT", body: JSON.stringify({ preferences: next }) })
      update({ backupDir: next.backupDir, backupAsked: true })
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["backups"] }); toast.success("Backup folder saved") },
    onError: (e) => toast.error(message(e, "Could not use that folder")),
  })

  if (!info) return <div className="h-40 animate-pulse rounded-xl bg-muted" />
  const changed = folder.trim() !== info.backup_dir
  const isDefault = info.backup_dir === info.default_backup_dir

  return (
    <div className="space-y-5">
      <SectionCard
        title={<span className="inline-flex items-center gap-2"><HardDrive className="h-4 w-4 text-muted-foreground" /> Where your data lives</span>}
        description="Projects, tasks, documents, knowledge and settings are in one folder on this computer. Nothing is sent to a Gravel server."
      >
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1.5 font-mono text-xs" title={info.data_dir}>{info.data_dir}</code>
          <Button size="sm" variant="outline" onClick={() => reveal.mutate("data")}><FolderOpen className="h-3.5 w-3.5" /> Show folder</Button>
        </div>
      </SectionCard>

      <SectionCard
        title={<span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-muted-foreground" /> Backups</span>}
        description={`Gravel copies its database once a day while it is open and keeps the newest ${info.keep} copies.`}
      >
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); saveFolder.mutate(folder) }}>
          <Field label="Backup folder" className="flex-1"
            hint={isDefault ? "Inside the data folder. A folder your backup or sync tool already covers (Documents, iCloud Drive, Dropbox) protects you if this disk fails. It must be in your home folder or on an external drive." : "Clear the field and save to go back to the default folder."}>
            <Input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={info.default_backup_dir} className="font-mono text-xs" spellCheck={false} />
          </Field>
          <Button type="submit" size="sm" variant="outline" className="h-9" disabled={!changed || saveFolder.isPending}>
            {saveFolder.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save
          </Button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-xs text-muted-foreground" aria-live="polite">
            {info.last_backup_at
              ? `Last backup ${formatRelativeTime(info.last_backup_at)} · ${info.backups.length} kept · ${formatBytes(info.backups[0].size)} each`
              : "No backup yet. The first one is written shortly after the app starts."}
          </p>
          <Button size="sm" variant="outline" onClick={() => reveal.mutate("backups")}><FolderOpen className="h-3.5 w-3.5" /> Show backups</Button>
          <Button size="sm" onClick={() => backUp.mutate()} disabled={backUp.isPending}>
            {backUp.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Back up now
          </Button>
        </div>

        <p className="mt-4 rounded-lg bg-muted/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
          To restore: quit Gravel, copy a backup file into the data folder and rename it to <code className="font-mono">gravel.db</code>, then open Gravel again.
          Backups hold the database only. Uploaded evidence files stay in the data folder, and saved API keys must be entered again on another computer.
        </p>
      </SectionCard>
    </div>
  )
}
