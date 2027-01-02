"use client"

import { useEffect, useRef, useState } from "react"
import { BookOpen, CircleHelp, Compass, MessageSquarePlus, Play, ShieldCheck, type LucideIcon } from "lucide-react"
import { useAuth } from "@/contexts/AuthContext"
import { usePreferences } from "@/contexts/PreferencesContext"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

const OPEN_EVENT = "gravel:open-guide"

/** Opens the "How Gravel works" walkthrough from anywhere in the app. */
export function openGuide(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

interface GuideStep {
  icon: LucideIcon
  title: string
  body: string
  /** Where in the app this happens */
  where: string
}

export const GUIDE_STEPS: GuideStep[] = [
  {
    icon: MessageSquarePlus,
    title: "Say what you want built",
    body: "A project holds one piece of software. Create one from a folder on this computer, from a GitHub repository, or from nothing. Then add a task in plain words, for example “Add a CSV export to the invoices page”.",
    where: "Projects → New, then the “Add a task” box. The box on Home does both in one go.",
  },
  {
    icon: Play,
    title: "Engineers take each task through stages",
    body: "Press Start in the box on Home, or Run engineers in the project. An engineer works one stage at a time with the AI engine you chose in Settings: it analyzes the task, writes a spec, plans the change, builds it, reviews it and verifies it. Each stage leaves a document you can read.",
    where: "Click a task to see its stages and documents. The Board shows every task under the stage it is in.",
  },
  {
    icon: CircleHelp,
    title: "They ask instead of guessing",
    body: "When a decision is missing, the engineer raises an open question. Pick one of the suggested answers or write your own. A blocking question holds the plan until you answer, defer or dismiss it.",
    where: "Inside the task, under Open questions.",
  },
  {
    icon: ShieldCheck,
    title: "You approve the important steps",
    body: "Stages with a gate stop and wait for you: Approve, Request changes or Stop. With the recommended workflow nothing is built before you approve the plan, and the result waits for your review.",
    where: "Home and Attention list everything that waits for you. The number beside them is how many.",
  },
  {
    icon: BookOpen,
    title: "Gravel learns your project",
    body: "It maps your code and hands each run the part its task touches. Decisions, patterns and conventions live under Knowledge: engineers read the accepted ones before they work, and propose new ones for you to accept.",
    where: "Project → Code for the map. Knowledge for decisions and conventions.",
  },
  {
    icon: Compass,
    title: "Finding your way",
    body: "Home shows what is running and what waits for you. Projects holds tasks, the code map and each project's settings. Settings is where you pick the AI engine and the backup folder. A small (?) explains a term, and resting the pointer on a button says what it does.",
    where: "This guide stays under your name in the corner of the window: How Gravel works.",
  },
]

/**
 * A short walkthrough of how work moves through Gravel. Shown once on first
 * launch, after any update popup (`hold`); `openGuide()` shows it again
 * (account menu, the checklist on Home).
 */
export default function Guide({ hold = false }: { hold?: boolean }) {
  const { user } = useAuth()
  const { prefs, update } = usePreferences()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const show = () => { setIndex(0); setOpen(true) }
    window.addEventListener(OPEN_EVENT, show)
    return () => window.removeEventListener(OPEN_EVENT, show)
  }, [])

  // First launch: once the account (and with it the saved preferences) has loaded, and only if never seen
  const seen = prefs.guideSeen || !!user?.preferences?.guideSeen
  const seenRef = useRef(seen)
  useEffect(() => { seenRef.current = seen }, [seen])
  const offered = useRef(false)
  // `hold`: another startup popup (an update, what's new) goes first
  const ready = !!user && !hold
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => {
      if (offered.current || seenRef.current) return
      offered.current = true
      setIndex(0)
      setOpen(true)
    }, 800)
    return () => clearTimeout(timer)
  }, [ready])

  function close() {
    setOpen(false)
    if (!prefs.guideSeen) update({ guideSeen: true })
  }

  const step = GUIDE_STEPS[index]
  const Icon = step.icon
  const last = index === GUIDE_STEPS.length - 1

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <p className="text-xs font-medium text-muted-foreground">How Gravel works · {index + 1} of {GUIDE_STEPS.length}</p>
          <DialogTitle className="flex items-center gap-2.5 pt-1 text-left">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Icon className="h-[18px] w-[18px]" />
            </span>
            {step.title}
          </DialogTitle>
          <DialogDescription className="pt-2 text-left leading-relaxed">{step.body}</DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed">
          <span className="font-semibold">Where: </span>{step.where}
        </p>
        <div className="flex items-center gap-2 pt-1">
          <div className="flex flex-1 items-center gap-1.5" aria-hidden>
            {GUIDE_STEPS.map((s, i) => (
              <span key={s.title} className={cn("h-1.5 rounded-full transition-all", i === index ? "w-5 bg-primary" : "w-1.5 bg-border")} />
            ))}
          </div>
          {!last && <Button type="button" size="sm" variant="ghost" onClick={close}>Skip</Button>}
          {index > 0 && <Button type="button" size="sm" variant="outline" onClick={() => setIndex(index - 1)}>Back</Button>}
          <Button type="button" size="sm" autoFocus onClick={() => (last ? close() : setIndex(index + 1))}>
            {last ? "Start using Gravel" : "Next"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
