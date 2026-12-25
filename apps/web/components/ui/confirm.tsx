"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmController, confirmLabelFor, initialFocus, type ConfirmOptions, type ConfirmRequest } from "@/lib/confirm"

export type Confirm = (options: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<Confirm | null>(null)

/**
 * Mounted once in the root layout. `useConfirm()` anywhere below asks a
 * question in an in-app dialog and resolves with the answer; it replaces
 * `window.confirm`, which the desktop window does not implement.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [controller] = useState(() => new ConfirmController())
  const [request, setRequest] = useState<ConfirmRequest | null>(null)
  // The last question stays on screen while the dialog animates out
  const [shown, setShown] = useState<ConfirmRequest | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => controller.subscribe((next) => {
    setRequest(next)
    if (next) setShown(next)
  }), [controller])

  // Leaving the page (or a hot reload) must not leave a caller waiting forever
  useEffect(() => () => controller.settle(false), [controller])

  const confirm = useCallback<Confirm>((options) => controller.ask(options), [controller])

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog open={!!request} onOpenChange={(open) => { if (!open) controller.settle(false) }}>
        {shown && (
          <DialogContent
            className="max-w-md"
            onOpenAutoFocus={(e) => {
              e.preventDefault()
              const target = initialFocus(shown) === "cancel" ? cancelRef.current : confirmRef.current
              target?.focus()
            }}
          >
            <DialogHeader>
              <DialogTitle className="pr-6 text-base leading-snug">{shown.title}</DialogTitle>
              {shown.description
                ? <DialogDescription>{shown.description}</DialogDescription>
                : <DialogDescription className="sr-only">Confirm or cancel.</DialogDescription>}
            </DialogHeader>
            <DialogFooter className="gap-2 sm:space-x-0">
              <Button ref={cancelRef} type="button" variant="outline" size="sm" onClick={() => controller.settle(false)}>
                Cancel
              </Button>
              <Button ref={confirmRef} type="button" size="sm" variant={shown.destructive ? "destructive" : "default"}
                onClick={() => controller.settle(true)}>
                {confirmLabelFor(shown)}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </ConfirmContext.Provider>
  )
}

/** `const confirm = useConfirm(); if (!(await confirm({ title, destructive: true }))) return` */
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext)
  if (!confirm) throw new Error("useConfirm must be used inside ConfirmProvider")
  return confirm
}
