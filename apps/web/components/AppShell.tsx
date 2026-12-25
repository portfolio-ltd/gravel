"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell, ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react"
import { usePreferences } from "@/contexts/PreferencesContext"
import { useAttentionTasks } from "@/hooks/useBoard"
import CommandPalette from "@/components/shell/CommandPalette"
import Guide from "@/components/onboarding/Guide"
import Updates from "@/components/updates/Updates"
import { BrandMark, NavGroups, SearchButton, ThemeToggle, UserMenu } from "@/components/shell/ShellParts"
import { Tooltip } from "@/components/ui/tooltip"
import { NAV, isItemActive, isMorePage, pageFor } from "@/lib/nav"
import { SectionTabs } from "@/components/shell/SectionTabs"
import { cn } from "@/lib/utils"

function AttentionBell({ count }: { count: number }) {
  return (
    <Tooltip side="bottom" content={count ? `${count} task${count === 1 ? " waits" : "s wait"} on you` : "Nothing waits on you"}>
    <Link
      href="/attention"
      aria-label={`Attention${count ? ` (${count})` : ""}`}
      className="relative flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      <Bell className="h-4 w-4" />
      {count > 0 && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-destructive" />}
    </Link>
    </Tooltip>
  )
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { prefs, update } = usePreferences()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  // Startup popups take turns: what's new or an update first, the walkthrough after
  const [updatesBusy, setUpdatesBusy] = useState(true)
  const { data: attentionTasks } = useAttentionTasks()
  const attentionCount = attentionTasks?.length ?? 0
  const collapsed = prefs.sidebarCollapsed

  useEffect(() => { setMobileOpen(false) }, [pathname])

  const currentLabel = pageFor(pathname)?.label

  const mobileDrawer = mobileOpen && (
    <div className="fixed inset-0 z-50 md:hidden">
      <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={() => setMobileOpen(false)} />
      <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r bg-sidebar animate-slide-in">
        <div className="flex h-14 items-center justify-between px-4">
          <BrandMark />
          <button onClick={() => setMobileOpen(false)} aria-label="Close menu" className="rounded-lg p-1.5 hover:bg-accent">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 px-3 pb-3">
          <SearchButton onClick={() => { setMobileOpen(false); setPaletteOpen(true) }} />
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          <NavGroups attentionCount={attentionCount} onNavigate={() => setMobileOpen(false)} />
        </div>
        <div className="border-t p-3"><UserMenu align="start" /></div>
      </aside>
    </div>
  )

  if (prefs.navLayout === "topbar") {
    const primary = NAV.filter((g) => !g.more).flatMap((g) => g.items)
    const moreOpen = prefs.navMore || isMorePage(pathname)
    const secondary = moreOpen ? NAV.filter((g) => g.more).flatMap((g) => g.items) : []
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-background">
        <header className="z-30 flex h-14 shrink-0 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur">
          <button className="rounded-lg p-1.5 hover:bg-accent md:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-4 w-4" />
          </button>
          <BrandMark />
          <nav className="no-scrollbar ml-2 hidden items-center gap-0.5 overflow-x-auto md:flex">
            {[...primary, ...secondary].map((item) => {
              const active = isItemActive(pathname, item)
              return (
                <Tooltip key={item.href} side="bottom" content={<><span className="block font-semibold">{item.label}</span><span className="text-muted-foreground">{item.hint}</span></>}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors",
                    active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <item.icon className="h-4 w-4" />
                  <span className="hidden lg:inline">{item.label}</span>
                  {item.badge === "attention" && attentionCount > 0 && (
                    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground">
                      {attentionCount}
                    </span>
                  )}
                </Link>
                </Tooltip>
              )
            })}
            <Tooltip side="bottom" content={moreOpen ? "Hide the advanced pages" : "Board, PRDs and workflows"}>
              <button
                type="button"
                onClick={() => update({ navMore: !moreOpen })}
                aria-expanded={moreOpen}
                className="flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <ChevronRight className={cn("h-4 w-4 transition-transform", moreOpen && "rotate-180")} />
                <span className="hidden lg:inline">{moreOpen ? "Less" : "More"}</span>
              </button>
            </Tooltip>
          </nav>
          <div className="flex-1" />
          <SearchButton onClick={() => setPaletteOpen(true)} className="hidden w-52 sm:flex" />
          <AttentionBell count={attentionCount} />
          <ThemeToggle />
          <UserMenu compact />
        </header>
        <main className="flex flex-1 flex-col overflow-hidden">
          <SectionTabs />
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
        </main>
        {mobileDrawer}
        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
        <Updates onBusy={setUpdatesBusy} />
        <Guide hold={updatesBusy} />
      </div>
    )
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex",
          collapsed ? "w-[60px]" : "w-60",
        )}
      >
        <div className={cn("flex h-14 items-center", collapsed ? "justify-center" : "justify-between px-4")}>
          <BrandMark collapsed={collapsed} />
          {!collapsed && (
            <Tooltip content="Collapse sidebar" side="right">
            <button
              onClick={() => update({ sidebarCollapsed: true })}
              aria-label="Collapse sidebar"
              className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
            </Tooltip>
          )}
        </div>
        <div className={cn("space-y-2 pb-3", collapsed ? "flex flex-col items-center px-2" : "px-3")}>
          <SearchButton onClick={() => setPaletteOpen(true)} collapsed={collapsed} />
        </div>
        <div className={cn("flex-1 overflow-y-auto pb-4", collapsed ? "px-2" : "px-3")}>
          <NavGroups collapsed={collapsed} attentionCount={attentionCount} />
        </div>
        <div className={cn("space-y-1 border-t border-sidebar-border p-2", collapsed && "flex flex-col items-center")}>
          {collapsed ? (
            <>
              <Tooltip content="Expand sidebar" side="right">
                <button
                  onClick={() => update({ sidebarCollapsed: false })}
                  aria-label="Expand sidebar"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              </Tooltip>
              <ThemeToggle />
              <UserMenu compact align="start" />
            </>
          ) : (
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1"><UserMenu align="start" /></div>
              <ThemeToggle />
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-30 flex h-12 shrink-0 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur md:hidden">
          <button className="rounded-lg p-1.5 hover:bg-accent" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-4 w-4" />
          </button>
          <span className="truncate text-sm font-semibold">{currentLabel ?? "Gravel"}</span>
          <div className="flex-1" />
          <button onClick={() => setPaletteOpen(true)} aria-label="Search" className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent">
            <Search className="h-4 w-4" />
          </button>
          <AttentionBell count={attentionCount} />
        </header>
        <main className="flex flex-1 flex-col overflow-hidden">
          <SectionTabs />
          <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
        </main>
      </div>
      {mobileDrawer}
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <Updates onBusy={setUpdatesBusy} />
      <Guide hold={updatesBusy} />
    </div>
  )
}
