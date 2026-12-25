"use client"

import * as React from "react"
import { Eye, EyeOff } from "lucide-react"
import { HelpHint } from "@/components/ui/tooltip"
import type { GlossaryKey } from "@/lib/glossary"
import { cn } from "@/lib/utils"

const field =
  "w-full rounded-lg border border-input bg-background px-3 text-sm shadow-sm transition-colors " +
  "placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 " +
  "focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50"

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(field, "h-9", className)} {...props} />,
)
Input.displayName = "Input"

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(field, "min-h-[80px] py-2", className)} {...props} />,
)
Textarea.displayName = "Textarea"

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => <select ref={ref} className={cn(field, "h-9 pr-8", className)} {...props} />,
)
Select.displayName = "Select"

/**
 * A field for an API key or token: hidden as it is typed, with a button to
 * show it. `label` names the field for screen readers and the show/hide button.
 */
export function SecretInput({ value, onChange, label, placeholder, className, ...props }: {
  value: string
  onChange: (value: string) => void
  label: string
  placeholder?: string
  className?: string
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "placeholder" | "className">) {
  const [show, setShow] = React.useState(false)
  return (
    <div className="relative">
      <Input
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        {...props}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className={cn("pr-9 font-mono", className)}
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={`${show ? "Hide" : "Show"} ${label}`}
        aria-pressed={show}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  )
}

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("block text-xs font-medium text-foreground/80", className)} {...props} />
}

export function Field({ label, hint, help, children, className }: {
  label: string
  hint?: React.ReactNode
  /** A glossary term (or custom content) explained in a (?) tooltip next to the label */
  help?: GlossaryKey | React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center gap-1">
        <Label>{label}</Label>
        {help !== undefined && (typeof help === "string"
          ? <HelpHint term={help as GlossaryKey} />
          : <HelpHint content={help} label={label} />)}
      </div>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Switch({ checked, onChange, disabled, label, className }: {
  checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string; className?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        checked ? "bg-primary" : "bg-input",
        className,
      )}
    >
      <span className={cn(
        "inline-block h-4 w-4 rounded-full bg-background shadow transition-transform",
        checked ? "translate-x-[18px]" : "translate-x-0.5",
      )} />
    </button>
  )
}

/** A row of mutually exclusive options — a compact radio group. */
export function Segmented<T extends string>({ value, onChange, options, className, size = "default" }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: React.ReactNode; icon?: React.ReactNode }[]
  className?: string
  size?: "sm" | "default"
}) {
  return (
    <div role="radiogroup" className={cn("inline-flex rounded-lg border bg-muted/50 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md font-medium transition-all",
            size === "sm" ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs",
            value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  )
}
