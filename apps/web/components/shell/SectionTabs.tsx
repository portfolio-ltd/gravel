"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { sectionFor } from "@/lib/nav"
import { cn } from "@/lib/utils"

/**
 * Tabs across the pages that share one sidebar entry (Workflows · Loops ·
 * Harnesses, Knowledge · Map, Settings · Engineers · GitHub). Rendered by the
 * shell above the page, so the pages themselves know nothing about it.
 */
export function SectionTabs() {
  const pathname = usePathname()
  const section = sectionFor(pathname)
  if (!section) return null
  const current = pathname.replace(/\/+$/, "")
  return (
    <nav aria-label="Section" className="flex shrink-0 items-center gap-1 border-b bg-background px-4 md:px-6">
      {section.map((page) => {
        const active = page.href === current
        return (
          <Link
            key={page.href}
            href={page.href}
            title={page.hint}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-sm font-medium transition-colors",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <page.icon className="h-3.5 w-3.5" />
            {page.label}
          </Link>
        )
      })}
    </nav>
  )
}
