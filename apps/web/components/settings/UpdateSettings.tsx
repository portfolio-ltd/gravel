"use client"

import { ArrowUpCircle } from "lucide-react"
import { usePreferences } from "@/contexts/PreferencesContext"
import { openUpdates } from "@/components/updates/Updates"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/form"
import { SectionCard } from "@/components/ui/page"
import { appVersion } from "@/lib/updates"

/** The running version, the automatic update check, and "Check now". */
export default function UpdateSettings() {
  const { prefs, update } = usePreferences()
  const version = appVersion()
  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><ArrowUpCircle className="h-4 w-4 text-muted-foreground" /> Updates</span>}
      description="When a newer Gravel is published, the app shows what changed and can download it for you. Updating never touches your data."
    >
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm">
          {version ? <>You have <span className="font-semibold">Gravel {version}</span>.</> : "Version unknown (not running in the desktop app)."}
        </p>
        <Button size="sm" variant="outline" onClick={openUpdates}>Check now</Button>
      </div>
      <div className="mt-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Check for updates when Gravel opens</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Asks GitHub for Gravel&rsquo;s newest release, a few times a day at most. Nothing about you, this computer or your work is sent.
            Turned off, Gravel only asks when you press Check now.
          </p>
        </div>
        <Switch checked={prefs.updateCheck !== false} onChange={(on) => update({ updateCheck: on })} label="Check for updates when Gravel opens" />
      </div>
    </SectionCard>
  )
}
