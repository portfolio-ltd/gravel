"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { useAuth } from "@/contexts/AuthContext"
import { usePreferences } from "@/contexts/PreferencesContext"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/form"
import { apiFetch } from "@/lib/api"
import { errorText } from "@/lib/labels"
import { cn } from "@/lib/utils"

interface BackupInfo {
  backup_dir: string
  default_backup_dir: string
  keep: number
}

/**
 * Asked once, on Home: where the daily backups go. Until it is answered the
 * backups sit inside the data folder, on the same disk as the data itself.
 * The same setting stays under Settings → Your data.
 */
export default function BackupPrompt({ className }: { className?: string }) {
  const qc = useQueryClient()
  const { user } = useAuth()
  const { prefs, update } = usePreferences()
  const { data: info } = useQuery<BackupInfo>({ queryKey: ["backups"], queryFn: () => apiFetch("/api/backups") })
  const [folder, setFolder] = useState("")

  const save = useMutation({
    mutationFn: async (path: string) => {
      const checked = await apiFetch<{ path: string }>("/api/backups/check", { method: "POST", body: JSON.stringify({ path }) })
      const next = { ...prefs, backupDir: checked.path, backupAsked: true }
      // Saved straight away (update() alone is debounced) so the next backup uses the folder
      await apiFetch("/api/users/me/preferences", { method: "PUT", body: JSON.stringify({ preferences: next }) })
      update({ backupDir: checked.path, backupAsked: true })
      return checked.path
    },
    onSuccess: (path) => { qc.invalidateQueries({ queryKey: ["backups"] }); toast.success(`Backups go to ${path}`) },
    onError: (e) => toast.error(errorText(e, "Could not use that folder")),
  })

  // Saved preferences arrive a moment after the page: read them from the account too, so an answered question never flashes
  const answered = prefs.backupAsked || !!prefs.backupDir || !!user?.preferences?.backupAsked || !!user?.preferences?.backupDir
  if (!user || !info || answered || info.backup_dir !== info.default_backup_dir) return null

  return (
    <form className={cn("surface p-4", className)} aria-label="Choose where backups go"
      onSubmit={(e) => { e.preventDefault(); if (folder.trim()) save.mutate(folder.trim()) }}>
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Where should Gravel keep its backups?</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Gravel copies its database once a day and keeps the newest {info.keep} copies. Right now they go inside its own data
            folder, on the same disk as the data. A folder your backup or sync tool covers (Documents, iCloud Drive, Dropbox) or
            an external drive protects you if this disk fails.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <Input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="/Users/you/Documents/Gravel backups"
              aria-label="Backup folder" className="flex-1 font-mono text-xs" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
            <Button type="submit" size="sm" className="h-9" disabled={!folder.trim() || save.isPending}>
              {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Use this folder
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => update({ backupAsked: true })}>
              Keep the default
            </Button>
          </div>
          <p className="mt-2 truncate text-[11px] text-muted-foreground" title={info.default_backup_dir}>
            Default: <span className="font-mono">{info.default_backup_dir}</span>. The folder is created if it does not exist. You can change it later under Settings.
          </p>
        </div>
      </div>
    </form>
  )
}
