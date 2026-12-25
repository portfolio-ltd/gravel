"use client"

import { MessageCircleQuestionMark } from "lucide-react"
import { usePreferences } from "@/contexts/PreferencesContext"
import { Switch } from "@/components/ui/form"
import { SectionCard } from "@/components/ui/page"

/** How much engineers may ask: a few questions that only you can answer, or none at all. */
export default function QuestionSettings() {
  const { prefs, update } = usePreferences()
  const asks = prefs.questions !== "none"
  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><MessageCircleQuestionMark className="h-4 w-4 text-muted-foreground" /> Questions</span>}
      description="Engineers decide what they can and list what they assumed in the document you approve, where you can correct it with a comment."
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Let engineers ask me</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {asks
              ? "On: an engineer may stop for up to three questions in a run, and only for what only you can know and would be costly to guess wrong. A question you answered is never asked again."
              : "Off: engineers never stop to ask. They take the usual choice and write it down as an assumption. They still stop when something is missing that they cannot work around, such as a login."}
          </p>
        </div>
        <Switch checked={asks} onChange={(on) => update({ questions: on ? "few" : "none" })} label="Let engineers ask me" />
      </div>
    </SectionCard>
  )
}
