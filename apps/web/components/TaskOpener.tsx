"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { useProject } from "@/hooks/useProjects"
import TaskDetailPanel from "@/components/TaskDetailPanel"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { errorText } from "@/lib/labels"

/** Overview items only carry ids — load the project to hand the panel a full task. */
export default function TaskOpener({ projectId, taskId, onClose }: { projectId: string; taskId: string; onClose: () => void }) {
  const { data: project, isFetching, isError, error, refetch } = useProject(projectId || null)
  const task = project?.tasks.find((t) => t.id === taskId)
  // A copy of the project from a moment ago may not hold a task that was just added:
  // look once more before saying the task is not there
  const [recheck, setRecheck] = useState<"no" | "running" | "done">("no")
  useEffect(() => {
    if (task || !project || isFetching || recheck !== "no") return
    setRecheck("running")
    void refetch({ cancelRefetch: false }).finally(() => setRecheck("done"))
  }, [task, project, isFetching, recheck, refetch])

  if (task) return <TaskDetailPanel task={task} onClose={onClose} />

  const failed = isError && !project
  const settled = !isFetching && recheck !== "running"
  const missing = settled && (!projectId || failed || (!!project && recheck === "done"))
  if (!missing) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20" onClick={onClose} role="presentation">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Opening the task" />
      </div>
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6 text-base leading-snug">
            {failed ? "This task could not be opened" : "This task is no longer there"}
          </DialogTitle>
          <DialogDescription>
            {failed
              ? errorText(error, "Its project could not be loaded.")
              : "It is not in its project any more. It may have been deleted."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:space-x-0">
          {failed && (
            <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>Try again</Button>
          )}
          <Button type="button" size="sm" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
