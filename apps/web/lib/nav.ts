import {
  BookOpen, Bot, FileText, FolderKanban, GitBranch, Inbox, Kanban, LayoutDashboard, Plug, Repeat,
  Settings, Waypoints, Wrench, type LucideIcon,
} from "lucide-react"

export interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  /** One plain sentence: what you do on this page (sidebar tooltip, command palette) */
  hint: string
  keywords?: string
  badge?: "attention"
  /** Pages that belong to this entry: the entry is lit on them, and its section's tabs lead to them */
  covers?: string[]
}

export interface NavGroup {
  /** Empty for the unlabeled top group */
  label: string
  /** Hidden behind the sidebar's "More" until opened */
  more?: boolean
  items: NavItem[]
}

const HOME: NavItem = { href: "/home", label: "Home", icon: LayoutDashboard, hint: "Ask for work, see what is running, and approve what waits on you.", keywords: "dashboard overview approvals", badge: "attention", covers: ["/attention"] }
const PROJECTS: NavItem = { href: "/projects", label: "Projects", icon: FolderKanban, hint: "Repositories and their tasks. Start here to give engineers work.", keywords: "repo tasks prd" }
const KNOWLEDGE: NavItem = { href: "/knowledge", label: "Knowledge", icon: BookOpen, hint: "Decisions, patterns and runbooks your engineers read before they work.", keywords: "decisions adr patterns glossary runbooks conventions wiki", covers: ["/map"] }
const SETTINGS: NavItem = { href: "/settings", label: "Settings", icon: Settings, hint: "Your AI engine, its engineers, GitHub, your data and appearance.", keywords: "appearance theme api keys models tokens cli", covers: ["/engineers", "/integrations"] }
const BOARD: NavItem = { href: "/board", label: "Board", icon: Kanban, hint: "Every task as a card, in a lane for its current stage.", keywords: "kanban tasks" }
const PRDS: NavItem = { href: "/prds", label: "PRDs", icon: FileText, hint: "Requirements documents that Gravel turns into tasks.", keywords: "requirements product spec" }
const WORKFLOWS: NavItem = { href: "/workflows", label: "Workflows", icon: GitBranch, hint: "The stages a task moves through, with their loops and agent settings.", keywords: "stages pipeline templates roles canvas", covers: ["/loops", "/harnesses"] }

const ATTENTION: NavItem = { href: "/attention", label: "Attention", icon: Inbox, hint: "Approvals, manual checkpoints, blocked runs and open questions waiting on you.", keywords: "approvals gates blocked inbox", badge: "attention" }
const MAP: NavItem = { href: "/map", label: "Map", icon: Waypoints, hint: "How knowledge, tasks and code link to each other, as a graph.", keywords: "graph knowledge map wikilinks backlinks obsidian" }
const LOOPS: NavItem = { href: "/loops", label: "Loops", icon: Repeat, hint: "Work, check, repeat: cycles inside a workflow, with an exit condition and limits.", keywords: "loop engineering iterate retry until green exit condition passes budget" }
const HARNESSES: NavItem = { href: "/harnesses", label: "Harnesses", icon: Wrench, hint: "Agent settings a stage can use: subagents, routing, test gates and limits.", keywords: "subagents routing test gate tools turns agent harness" }
const ENGINEERS: NavItem = { href: "/engineers", label: "Engineers", icon: Bot, hint: "The AI workers that run stages on this computer.", keywords: "agents runtimes runners" }
const INTEGRATIONS: NavItem = { href: "/integrations", label: "GitHub", icon: Plug, hint: "Connect GitHub; see what it is used for.", keywords: "github connect token integrations" }

// One source for the sidebar, the top bar and the command palette.
// The first group is everything a new user needs: see what's happening, give
// engineers work, read what they know, set up. Three more pages sit behind "More"
// (`more: true`). Everything else is a tab of the entry it belongs to (SECTIONS):
// loops and harnesses are parts of a workflow, the map is a view of the knowledge,
// engineers and GitHub are settings. The command palette lists every page.
export const NAV: NavGroup[] = [
  { label: "", items: [HOME, PROJECTS, KNOWLEDGE, SETTINGS] },
  { label: "", more: true, items: [BOARD, PRDS, WORKFLOWS] },
]

/** Pages shown as tabs of one sidebar entry, in tab order. The first is the entry itself. */
export const SECTIONS: NavItem[][] = [
  [KNOWLEDGE, MAP],
  [WORKFLOWS, LOOPS, HARNESSES],
  [SETTINGS, ENGINEERS, INTEGRATIONS],
]

/** Every page with its own address, for search and for the top bar's title. */
export const ALL_PAGES: NavItem[] = [HOME, ATTENTION, PROJECTS, BOARD, PRDS, KNOWLEDGE, MAP, WORKFLOWS, LOOPS, HARNESSES, SETTINGS, ENGINEERS, INTEGRATIONS]

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** Is this sidebar entry the one for the current page (its own page or one it covers)? */
export function isItemActive(pathname: string, item: NavItem): boolean {
  return isActive(pathname, item.href) || (item.covers ?? []).some((href) => isActive(pathname, href))
}

/** Is this page one of the items behind "More"? Then the sidebar opens that section. */
export function isMorePage(pathname: string): boolean {
  return NAV.some((g) => g.more && g.items.some((i) => isItemActive(pathname, i)))
}

/** The tabs to show above this page: only on a section's own pages, not on their sub-pages. */
export function sectionFor(pathname: string): NavItem[] | null {
  const path = pathname.replace(/\/+$/, "") || "/"
  return SECTIONS.find((section) => section.some((page) => page.href === path)) ?? null
}

/** The page this address belongs to, for the top bar. */
export function pageFor(pathname: string): NavItem | undefined {
  return ALL_PAGES.find((page) => isActive(pathname, page.href))
}
