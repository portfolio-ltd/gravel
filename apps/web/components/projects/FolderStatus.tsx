"use client"

import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { CircleAlert, FolderGit2, Loader2 } from "lucide-react"
import { apiFetch } from "@/lib/api"
import { isFolderPath } from "@/lib/quickStart"

/** What the API found in a folder on this computer (POST /api/projects/check-folder). */
export interface FolderCheck {
  path: string
  name: string
  branch: string
  commit: string
  github_repo: string | null
  uncommitted: number
  files: number
}

/** Checks a typed folder path once typing pauses. Idle for anything that is not a folder path. */
export function useFolderCheck(input: string) {
  const typed = input.trim()
  const [path, setPath] = useState(typed)
  useEffect(() => {
    const timer = setTimeout(() => setPath(typed), 500)
    return () => clearTimeout(timer)
  }, [typed])
  return useQuery<FolderCheck, Error>({
    queryKey: ["folder-check", path],
    queryFn: () => apiFetch<FolderCheck>("/api/projects/check-folder", { method: "POST", body: JSON.stringify({ path }) }),
    enabled: isFolderPath(path),
    retry: false,
    staleTime: 10_000,
  })
}

/** One line under a repository field: what Gravel found in the folder, or why it cannot use it. */
export function FolderStatus({ input, check }: { input: string; check: ReturnType<typeof useFolderCheck> }) {
  if (!isFolderPath(input)) return null
  if (check.error) {
    return (
      <p className="flex items-start gap-1.5 text-[11px] text-destructive" role="alert">
        <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" /> {check.error.message}
      </p>
    )
  }
  if (!check.data || check.isFetching) {
    return (
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" /> Looking at the folder…
      </p>
    )
  }
  const { branch, files, uncommitted, github_repo } = check.data
  return (
    <div className="space-y-0.5 text-[11px] text-muted-foreground" aria-live="polite">
      <p className="flex items-start gap-1.5 text-success">
        <FolderGit2 className="mt-0.5 h-3 w-3 shrink-0" />
        <span>
          Git repository on <span className="font-mono">{branch}</span>, {files.toLocaleString()} {files === 1 ? "file" : "files"}
          {github_repo ? `, linked to ${github_repo} on GitHub` : ""}. Gravel maps it and works on task branches inside it.
        </span>
      </p>
      {uncommitted > 0 && (
        <p className="pl-[18px]">
          {uncommitted.toLocaleString()} uncommitted {uncommitted === 1 ? "change is" : "changes are"} not included. Engineers start from the last commit.
        </p>
      )}
    </div>
  )
}
