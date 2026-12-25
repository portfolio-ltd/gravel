"use client"

import { useRef, type ReactNode } from "react"
import { Loader2, Upload } from "lucide-react"
import { toast } from "sonner"
import { useImportPRD } from "@/hooks/usePRDs"
import { Button, type ButtonProps } from "@/components/ui/button"
import { errorText } from "@/lib/labels"
import { isPrdFile, notPrdFileText, PRD_FILE_ACCEPT } from "@/lib/projectPage"
import type { PRD } from "@/types"

/**
 * A button that opens the file chooser and saves the chosen file as a PRD
 * (its text becomes the body). `onImported` gets the new PRD.
 */
export default function PRDImportButton({ onImported, children, ...button }: {
  onImported: (prd: PRD) => void
  children: ReactNode
} & Omit<ButtonProps, "onClick" | "children" | "type">) {
  const importPRD = useImportPRD()
  const input = useRef<HTMLInputElement>(null)

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    if (!isPrdFile(file.name)) {
      toast.error(notPrdFileText(file.name))
      return
    }
    try {
      onImported(await importPRD.mutateAsync(file))
    } catch (err) {
      toast.error(errorText(err, "The file could not be added"))
    }
  }

  return (
    <>
      <Button type="button" {...button} onClick={() => input.current?.click()} disabled={button.disabled || importPRD.isPending}>
        {importPRD.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
        {children}
      </Button>
      <input ref={input} type="file" className="hidden" accept={PRD_FILE_ACCEPT} onChange={onChange} />
    </>
  )
}
