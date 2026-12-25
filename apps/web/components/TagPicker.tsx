"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Tag as TagIcon, Check, Loader2, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { useCreateTag, useDeleteTag, useTags } from "@/hooks/useTags"
import TagChip from "@/components/TagChip"
import { useConfirm } from "@/components/ui/confirm"
import { errorText } from "@/lib/labels"
import { defaultRowIndex, nextTagColor, TAG_NAME_MAX, tagPickerRows } from "@/lib/tags"
import { cn } from "@/lib/utils"
import type { Tag } from "@/types"

interface Props {
  selected: Tag[]
  onChange: (tagIds: string[]) => void
  disabled?: boolean
}

/**
 * The tags of one task or PRD, with a picker to change them. Typing a name
 * that is not a tag yet offers to create it; each tag in the list can be
 * deleted for good. Arrow keys move, Enter picks or creates, Escape closes.
 */
export default function TagPicker({ selected, onChange, disabled }: Props) {
  const { data: allTags } = useTags()
  const create = useCreateTag()
  const del = useDeleteTag()
  const confirm = useConfirm()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  // The row chosen with the arrow keys; null until one is, then Enter follows the typed text
  const [chosen, setChosen] = useState<number | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  const tags = allTags ?? []
  const selectedIds = new Set(selected.map((t) => t.id))
  const rows = tagPickerRows(tags, query)
  const active = rows.length ? Math.min(chosen ?? defaultRowIndex(rows, query), rows.length - 1) : -1

  function close() {
    setOpen(false)
    setQuery("")
    setChosen(null)
  }

  useEffect(() => {
    if (!open) return
    // Escape closes the picker only. Listening on the window's capture phase puts
    // this ahead of the task panel's own Escape handler, wherever the focus is.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      const layer = document.activeElement?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')
      // A dialog opened from the picker (the delete confirmation) closes first
      if (layer && rootRef.current && !layer.contains(rootRef.current)) return
      e.stopPropagation()
      e.preventDefault()
      setOpen(false)
      setQuery("")
      setChosen(null)
      triggerRef.current?.focus()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [open])

  function toggle(tagId: string) {
    const next = new Set(selectedIds)
    if (next.has(tagId)) next.delete(tagId)
    else next.add(tagId)
    onChange([...next])
  }

  function createTag(name: string) {
    if (create.isPending) return
    create.mutate({ name, color: nextTagColor(tags) }, {
      onSuccess: (tag) => {
        onChange([...selectedIds, tag.id])
        setQuery("")
        setChosen(null)
        inputRef.current?.focus()
      },
      onError: (e) => toast.error(errorText(e, "Could not create the tag")),
    })
  }

  async function deleteTag(tag: Tag) {
    const yes = await confirm({
      title: `Delete the tag “${tag.name}”?`,
      description: "It is removed from every task and PRD that has it. This cannot be undone.",
      destructive: true,
    })
    if (!yes) return
    del.mutate(tag.id, {
      onSuccess: () => toast.success(`Deleted the tag “${tag.name}”`),
      onError: (e) => toast.error(errorText(e, "Could not delete the tag")),
    })
  }

  function act(index: number) {
    const row = rows[index]
    if (!row) return
    if (row.kind === "tag") toggle(row.tag.id)
    else createTag(row.name)
  }

  function onInputKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      if (!rows.length) return
      const step = e.key === "ArrowDown" ? 1 : -1
      setChosen((active + step + rows.length) % rows.length)
    } else if (e.key === "Enter") {
      e.preventDefault()
      act(active)
    }
  }

  return (
    <div className="relative" ref={rootRef}>
      <div className="flex items-center gap-1.5 flex-wrap">
        {selected.map((t) => <TagChip key={t.id} tag={t} />)}
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
          className="flex items-center gap-1 text-[10px] px-2 py-1 rounded-full border border-dashed text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        >
          <TagIcon className="w-2.5 h-2.5" /> {selected.length ? "Edit" : "Add tags"}
        </button>
      </div>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} aria-hidden />
          <div className="absolute z-50 mt-1 w-60 rounded-xl border bg-background shadow-lg p-1.5">
            <input
              ref={inputRef}
              autoFocus
              value={query}
              maxLength={TAG_NAME_MAX}
              onChange={(e) => { setQuery(e.target.value); setChosen(null) }}
              onKeyDown={onInputKey}
              placeholder={tags.length ? "Find or create a tag…" : "Name a new tag…"}
              aria-label="Find or create a tag"
              aria-controls={listId}
              className="mb-1 h-7 w-full rounded-lg border border-input bg-background px-2 text-xs placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            />
            <ul id={listId} className="max-h-56 overflow-y-auto">
              {rows.length === 0 && (
                <li className="p-2 text-xs text-muted-foreground">
                  {tags.length === 0 ? "No tags yet. Type a name to create one." : "No matching tag."}
                </li>
              )}
              {rows.map((row, i) => row.kind === "tag" ? (
                <li key={row.tag.id}
                  className={cn("group flex items-center rounded-lg hover:bg-muted", i === active && "bg-muted")}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selectedIds.has(row.tag.id)}
                    onClick={() => toggle(row.tag.id)}
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs",
                      selectedIds.has(row.tag.id) && "font-medium"
                    )}
                  >
                    <Check className={cn("w-3 h-3 shrink-0", selectedIds.has(row.tag.id) ? "opacity-100" : "opacity-0")} />
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: row.tag.color }} />
                    <span className="truncate">{row.tag.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete the tag ${row.tag.name}`}
                    title="Delete this tag everywhere"
                    disabled={del.isPending}
                    onClick={() => deleteTag(row.tag)}
                    className="mr-1 shrink-0 rounded p-1 text-muted-foreground opacity-0 hover:text-destructive focus:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              ) : (
                <li key="create">
                  <button
                    type="button"
                    disabled={create.isPending}
                    onClick={() => createTag(row.name)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-muted",
                      i === active && "bg-muted",
                    )}
                  >
                    {create.isPending
                      ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                      : <Plus className="h-3 w-3 shrink-0" />}
                    <span className="min-w-0 break-words">Create tag “{row.name}”</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  )
}
