"use client"

import { BellRing } from "lucide-react"
import { usePreferences } from "@/contexts/PreferencesContext"
import { Switch } from "@/components/ui/form"
import { SectionCard } from "@/components/ui/page"

/** Whether Gravel sends system notifications while its window is not in front. */
export default function NotificationSettings() {
  const { prefs, update } = usePreferences()
  const on = prefs.notifications !== false
  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><BellRing className="h-4 w-4 text-muted-foreground" /> Notifications</span>}
      description="How you hear that an engineer needs you while you are working in another app."
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Notify me when Gravel is in the background</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {on
              ? "On: a notification when a stage is ready for your approval, an engineer needs an answer or is stuck, a stage fails, or a task is finished. Clicking it opens that task. Nothing is sent while Gravel's window is in front."
              : "Off: no notifications. You see what waits for you when you come back to Gravel."}
            {" "}The number on Gravel&apos;s icon shows how many wait for you either way.
          </p>
        </div>
        <Switch checked={on} onChange={(next) => update({ notifications: next })} label="Notify me when Gravel is in the background" />
      </div>
    </SectionCard>
  )
}
