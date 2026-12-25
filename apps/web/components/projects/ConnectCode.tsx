"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/form"
import { FolderStatus, useFolderCheck } from "@/components/projects/FolderStatus"
import { useUpdateProject } from "@/hooks/useProjects"
import { errorText } from "@/lib/labels"
import type { Project } from "@/types"

/**
 * Connects a project that has no code yet: one field for a folder on this
 * computer or a GitHub repository. Shown where the code would be, so nobody
 * has to find the Settings tab first.
 */
export default function ConnectCode({ project }: { project: Project }) {
  const updateProject = useUpdateProject(project.id)
  const [source, setSource] = useState("")
  const folder = useFolderCheck(source)
  const typed = source.trim()
  const blocked = !typed || updateProject.isPending || Boolean(folder.error)

  async function handleConnect() {
    try {
      await updateProject.mutateAsync({ repo_url: typed })
      toast.success("Code connected. Gravel is mapping it")
    } catch (e) {
      toast.error(errorText(e, "Could not connect the code"))
    }
  }

  return (
    <form
      className="w-[min(36rem,78vw)] space-y-1.5 text-left"
      onSubmit={(e) => { e.preventDefault(); if (!blocked) void handleConnect() }}
    >
      <div className="flex gap-2">
        <Input
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="/Users/you/code/my-app or https://github.com/owner/repo"
          aria-label="Folder on this computer or GitHub repository"
          className="font-mono text-xs"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <Button type="submit" size="sm" disabled={blocked}>
          {updateProject.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Connect
        </Button>
      </div>
      <FolderStatus input={source} check={folder} />
    </form>
  )
}
