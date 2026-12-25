"use client"

import { Check } from "lucide-react"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { PROJECT_PHASES, PROJECT_PHASE_ORDER } from "@/lib/labels"
import type { ProjectStatus } from "@/types"

interface WorkflowStepperProps {
  status: ProjectStatus
  className?: string
}

export default function WorkflowStepper({ status, className }: WorkflowStepperProps) {
  const current = PROJECT_PHASE_ORDER[status]

  return (
    <div className={cn("flex items-center gap-0", className)}>
      {PROJECT_PHASES.map((step, i) => {
        const idx = PROJECT_PHASE_ORDER[step.status]
        const done = idx < current
        const active = idx === current

        return (
          <div key={step.status} className="flex items-center">
            <Tooltip side="bottom" content={<><span className="block font-semibold">{step.label}{active ? " (now)" : ""}</span><span className="text-muted-foreground">{step.hint}</span></>}>
            <div className="flex flex-col items-center gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={0}>
              <div className={cn(
                "w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2 transition-all",
                done   ? "bg-success border-success text-success-foreground"
                       : active ? "bg-primary border-primary text-primary-foreground"
                       : "bg-background border-border text-muted-foreground"
              )}>
                {done ? <Check className="w-3.5 h-3.5" /> : i + 1}
              </div>
              <span className={cn("text-[10px] font-medium whitespace-nowrap",
                active ? "text-foreground" : done ? "text-success" : "text-muted-foreground"
              )}>{step.label}</span>
            </div>
            </Tooltip>
            {i < PROJECT_PHASES.length - 1 && (
              <div className={cn(
                "h-0.5 w-8 mx-1 mb-4 transition-all",
                idx < current ? "bg-success/60" : "bg-border"
              )} />
            )}
          </div>
        )
      })}
    </div>
  )
}
