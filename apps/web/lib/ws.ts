"use client"

import { apiBase, apiToken } from "./connection"

export type WsMessage = {
  type: string
  [key: string]: unknown
}

export type WsHandler = (msg: WsMessage) => void

export class ProjectSocket {
  private ws: WebSocket | null = null
  private handlers: WsHandler[] = []
  private retryDelay = 1000
  private maxDelay = 30000
  private stopped = false

  constructor(private projectId: string) {}

  connect() {
    if (this.stopped) return
    const base = apiBase().replace(/^http/, "ws")
    this.ws = new WebSocket(`${base}/ws/${this.projectId}?token=${encodeURIComponent(apiToken())}`)

    this.ws.onmessage = (e) => {
      try {
        const msg: WsMessage = JSON.parse(e.data)
        this.handlers.forEach((h) => h(msg))
      } catch {}
    }

    this.ws.onclose = () => {
      if (this.stopped) return
      setTimeout(() => {
        this.retryDelay = Math.min(this.retryDelay * 2, this.maxDelay)
        this.connect()
      }, this.retryDelay)
    }

    this.ws.onopen = () => {
      this.retryDelay = 1000
    }
  }

  on(handler: WsHandler) {
    this.handlers.push(handler)
    return () => { this.handlers = this.handlers.filter((h) => h !== handler) }
  }

  disconnect() {
    this.stopped = true
    this.ws?.close()
    this.ws = null
  }

  get readyState() {
    return this.ws?.readyState ?? WebSocket.CLOSED
  }
}

/**
 * One shared thing per key, counted by its holders: the first `acquire` opens it,
 * later ones get the same one, and it is closed when the last holder releases it.
 * The project socket uses it so that a page and the task panel open on top of
 * it listen on one connection instead of two.
 */
export class SharedPool<T> {
  private entries = new Map<string, { value: T; holders: number }>()

  constructor(
    private open: (key: string) => T,
    private close: (value: T, key: string) => void,
  ) {}

  acquire(key: string): T {
    const entry = this.entries.get(key)
    if (entry) {
      entry.holders += 1
      return entry.value
    }
    const value = this.open(key)
    this.entries.set(key, { value, holders: 1 })
    return value
  }

  /** Give up one use of `key`. Releasing a key nobody holds does nothing. */
  release(key: string): void {
    const entry = this.entries.get(key)
    if (!entry) return
    entry.holders -= 1
    if (entry.holders > 0) return
    this.entries.delete(key)
    this.close(entry.value, key)
  }

  /** How many holders `key` has (0 when it is not open). */
  holders(key: string): number {
    return this.entries.get(key)?.holders ?? 0
  }
}
