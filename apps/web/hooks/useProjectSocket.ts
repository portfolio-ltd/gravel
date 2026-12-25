"use client"

import { useEffect, useState } from "react"
import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { ProjectSocket, SharedPool } from "@/lib/ws"
import type { WsMessage } from "@/lib/ws"

/** Refresh whatever a message from the project's socket made stale. */
function applyMessage(qc: QueryClient, projectId: string, msg: WsMessage) {
  switch (msg.type) {
    case "task.updated":
    case "task.created":
    case "task.deleted":
      qc.invalidateQueries({ queryKey: ["tasks", projectId] })
      qc.invalidateQueries({ queryKey: ["project", projectId] })
      // The project list shows each project's state and progress, which follow its tasks
      qc.invalidateQueries({ queryKey: ["projects"] })
      qc.invalidateQueries({ queryKey: ["board"] })
      if (typeof (msg.task as { id?: string } | undefined)?.id === "string") {
        qc.invalidateQueries({ queryKey: ["task-runs", (msg.task as { id: string }).id] })
      }
      break
    case "task.artifacts":
      // A stage produced documents / criteria / questions, or you edited them
      if (typeof msg.task_id === "string") {
        qc.invalidateQueries({ queryKey: ["task-documents", msg.task_id] })
        qc.invalidateQueries({ queryKey: ["task-questions", msg.task_id] })
      }
      qc.invalidateQueries({ queryKey: ["tasks", projectId] })
      qc.invalidateQueries({ queryKey: ["project", projectId] })
      qc.invalidateQueries({ queryKey: ["knowledge"] })
      qc.invalidateQueries({ queryKey: ["knowledge-map"] })
      break
    case "tasks.imported":
      qc.invalidateQueries({ queryKey: ["tasks", projectId] })
      qc.invalidateQueries({ queryKey: ["project", projectId] })
      qc.invalidateQueries({ queryKey: ["projects"] })
      qc.invalidateQueries({ queryKey: ["board"] })
      break
    case "changelog.added":
      // The changelog is part of the project detail
      qc.invalidateQueries({ queryKey: ["project", projectId] })
      break
    case "agent.progress":
      qc.invalidateQueries({ queryKey: ["project", projectId] })
      break
    case "task_run.outcome":
      // A run hit an approval gate or got blocked — refresh attention surfaces
      qc.invalidateQueries({ queryKey: ["attention-tasks"] })
      qc.invalidateQueries({ queryKey: ["metrics"] })
      qc.invalidateQueries({ queryKey: ["board"] })
      if (typeof msg.task_id === "string") {
        qc.invalidateQueries({ queryKey: ["task-runs", msg.task_id] })
      }
      break
    case "code_graph.updated":
      qc.invalidateQueries({ queryKey: ["code-graph", projectId] })
      break
    case "engineer.heartbeat":
      qc.invalidateQueries({ queryKey: ["engineers"] })
      break
  }
}

// One socket per project however many places listen (a page, and the task panel
// open on top of it). The socket's one handler refreshes the query cache, which
// every listener reads from.
const pools = new WeakMap<QueryClient, SharedPool<ProjectSocket>>()

function poolFor(qc: QueryClient): SharedPool<ProjectSocket> {
  let pool = pools.get(qc)
  if (!pool) {
    pool = new SharedPool<ProjectSocket>(
      (projectId) => {
        const socket = new ProjectSocket(projectId)
        socket.on((msg) => applyMessage(qc, projectId, msg))
        socket.connect()
        return socket
      },
      (socket) => socket.disconnect(),
    )
    pools.set(qc, pool)
  }
  return pool
}

/**
 * Live updates for one project while the calling component is mounted. Safe to
 * call from several components for the same project: they share one socket,
 * which closes when the last of them unmounts.
 */
export function useProjectSocket(projectId: string | null) {
  const qc = useQueryClient()
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!projectId) return

    const pool = poolFor(qc)
    const socket = pool.acquire(projectId)

    // Poll connection state
    const interval = setInterval(() => {
      setConnected(socket.readyState === WebSocket.OPEN)
    }, 2000)

    return () => {
      clearInterval(interval)
      pool.release(projectId)
    }
  }, [projectId, qc])

  return { connected }
}
