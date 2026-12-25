/**
 * The state behind the in-app confirmation dialog (components/ui/confirm.tsx).
 *
 * The desktop window has no `window.confirm`: the webview answers "Cancel"
 * without showing anything. So a question is a promise that the dialog settles.
 * Kept free of React so it can be tested without a browser.
 */
export interface ConfirmOptions {
  title: string
  description?: string
  /** The confirming button's text; "Delete" for destructive questions, "Continue" otherwise. */
  confirmLabel?: string
  /** Colours the confirming button as dangerous and puts the first focus on Cancel. */
  destructive?: boolean
}

export interface ConfirmRequest extends ConfirmOptions {
  id: number
}

export type ConfirmListener = (request: ConfirmRequest | null) => void

export class ConfirmController {
  private current: { request: ConfirmRequest; resolve: (answer: boolean) => void } | null = null
  private listeners = new Set<ConfirmListener>()
  private nextId = 1

  /** The question being shown, or null. */
  get request(): ConfirmRequest | null {
    return this.current?.request ?? null
  }

  /** Ask; resolves true on confirm, false on Cancel, Escape or a click outside. */
  ask(options: ConfirmOptions): Promise<boolean> {
    // One question at a time: a new one answers "no" to the one still open
    this.settle(false)
    return new Promise<boolean>((resolve) => {
      this.current = { request: { ...options, id: this.nextId++ }, resolve }
      this.emit()
    })
  }

  /** Answer the open question. Does nothing when none is open. */
  settle(answer: boolean): void {
    const open = this.current
    if (!open) return
    this.current = null
    open.resolve(answer)
    this.emit()
  }

  subscribe(listener: ConfirmListener): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private emit(): void {
    const request = this.request
    this.listeners.forEach((listener) => listener(request))
  }
}

/** Which button gets the first focus, so Enter never deletes by accident. */
export function initialFocus(options: Pick<ConfirmOptions, "destructive">): "cancel" | "confirm" {
  return options.destructive ? "cancel" : "confirm"
}

export function confirmLabelFor(options: Pick<ConfirmOptions, "confirmLabel" | "destructive">): string {
  return options.confirmLabel ?? (options.destructive ? "Delete" : "Continue")
}
