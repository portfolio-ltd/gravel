# Customizing Gravel

## Appearance (per user)

Settings → Appearance controls:

- **Theme** — light, dark or follow the system
- **Accent color** — presets or any hex color
- **Density** — compact, default or comfortable (scales the whole interface)
- **Corner radius** — sharp, default or round
- **Font** — Inter, Geist, IBM Plex Sans or the system font
- **Navigation** — sidebar (collapsible) or top bar
- **Reduced motion**
- **Board** — which fields cards show (priority, type, tags, stage, criteria
  progress, open questions, links), compact cards, hidden columns
- **Home** — which dashboard widgets appear and in what order

Preferences apply instantly, are cached locally (so pages never flash the
wrong theme), and sync to `PUT /api/users/me/preferences` so they follow you
across devices.

## Home dashboard

Home shows what the engineers are doing and what is waiting on you. Every
figure comes from recorded runs; nothing is estimated from outside data.

- **This week**: four cards for the last 7 days, each compared with the 7
  days before. *Waiting for you* counts open human gates and how long the
  oldest has waited. *Stages finished* counts runs that completed their stage
  (not ones that stopped for a person or failed). *Agent time* adds up
  claimed → finished time of runs that ended in the window. *AI cost* comes
  from the usage ledger and is shown at API prices; with a Claude Code or
  Codex subscription it measures usage, it is not a charge.
- **Needs your approval**: open gates with who did the work, the stage and
  how long it has waited, with Approve / Request changes / Stop in the row.
- **Running now** (`GET /api/overview/running`): every run without an
  outcome, claimed or queued. Each row shows the engineer, *Step n of m* in the
  project's pipeline, and a live elapsed timer. The bar fills against
  **Usually ~X**, the median duration of the last 20 successful runs of the same
  stage (or phase), shown only once there are at least 3.
  A claimed run without a heartbeat for 3 minutes shows **No heartbeat for X**.

- **Ask your engineers** (next to the greeting): type or dictate a request
  and pick a project. The first line becomes the task title, and the full text
  is kept in the description when the title is shortened or there are more
  lines. **Start** (the main button, ⌘↵) adds the task and queues it on its
  first stage (`POST /api/projects/{id}/tasks/{task_id}/start`). Unlike the
  project's Run button, it leaves other pending tasks alone. The start is
  refused (409) while the task's dependencies are unfinished; the task is
  still added. With no runner online, the in-process executor runs it.
  **Add to backlog** (⇧⌘↵) only adds the task, for later.

The sidebar's **Recent** list shows the projects you opened last in this
browser (kept in local storage), topped up with the projects with the latest
activity.

Widgets added in a release are slotted into saved layouts once (next to
the widget before them); hiding one afterwards sticks.

## Notifications (per user)

While the window is not in front, Gravel sends a system notification when a
run starts to wait for you (an approval, a question, a stage that is stuck or
failed) and when a task is finished. A click opens the task on the board. The
number on the app's icon is the number of runs that wait for you.
Settings → AI engine → **Notifications** switches the notifications off
(`notifications` in the preferences); the number stays.

The service decides what is new (`apps/api/services/notices.py`,
`GET /api/overview/notices?after=<cursor>`); the shell asks every five seconds
and shows it (`watch_notices` in `apps/desktop/src-tauri/src/lib.rs`). The
first answer of a launch only says where the list stands, so nothing old is
announced, and several notices at once become one with the count.

## Keep going (per project)

A project's Settings tab has **Keep going**. When it is on and a task
finishes, the next task that has not started begins: the first one in the
order of the task list that never had a run and waits on no unfinished task
(`task_graph.start_next`). One finished task starts one task, so as many stay
in work as you set going. Tasks that were waiting on the finished one start
either way, and count as that one. It is off for new and existing projects.

## Voice input (per user)

Every prose field — task comments, "request changes" notes, answers to open
questions, the PRD chat and body, knowledge entries — has a microphone button.
Gravel's local service never receives audio.

In the desktop app on macOS the button starts the system's own **Dictation**
in the text box next to it, the same as Edit → Start Dictation: macOS listens
and types the words, in the language set under System Settings → Keyboard →
Dictation, and offers to switch Dictation on the first time. The page asks the
shell for it with a `gravel://dictate` request that never loads
(`apps/desktop/src-tauri/src/lib.rs`, `apps/web/lib/dictation.ts`).

Anywhere else (the UI in a browser during development) the button uses the
Web Speech API of that browser, in the language picked under Settings →
Profile → **Voice input**. Only English variants (US, UK, India, Australia)
are offered there: a locale is listed in `apps/web/lib/dictation.ts` once
someone has tested it. Where there is no speech recognition the buttons are
not shown.

## Workflows

- Start from a template (`POST /api/workflows/from-template`) or build from
  scratch on the Workflows page.
- Each stage has a **role** (`analyze`, `refine`, `plan`, `build`, `review`,
  `verify`, `deploy`, `custom`). Leave instructions empty to use the role's
  defaults, or write your own — the grounding guidance (knowledge base, earlier
  documents, glossary) is always appended.
- Toggle the approval gate, the open-question gate and AI vs. manual
  execution per stage, and optionally pin a stage to one engineer. Going back
  to an earlier stage is a loop ([loops.md](loops.md)).
- Pick a **model** per stage — say a cheap model for Analyze and a strong one
  for Build — or leave it on the project's model.

Templates and role instructions live in `apps/api/services/sdlc.py`
(`WORKFLOW_TEMPLATES`, `STAGE_ROLES`). Adding a template is a dictionary entry.

## Models and pricing

- The model is set in two places: on the **project**, and optionally on a
  **stage**. A run uses the stage's model if the stage sets one, otherwise
  the project's. Engineers have no model of their own. The rule lives in one
  place, `resolve_model` in `apps/api/services/llm.py`.
- `DEFAULT_MODEL` (env) is what a new project starts with.
- Claude Code and Codex each serve their own provider's models. A model from
  another provider falls back to that AI CLI's own model, with a note in the
  run log.
- The model menu shown in the UI is `apps/api/services/model_catalog.py`
  (served at `GET /api/meta`). Any id the provider accepts can still be typed
  in directly.
- Cost estimates come from the prefix-matched price map in
  `apps/api/services/token_usage.py` (USD per million tokens). Every call is
  recorded with the model it actually used, so per-stage models are priced
  individually and still roll up into the task, project and overall totals.

## Knowledge base

Seed the Knowledge page with your decision records, patterns, glossary and
conventions; scope each entry to every project or a single one. Export accepted
knowledge as one markdown file with `GET /api/knowledge/export` — handy to
commit as `docs/KNOWLEDGE.md` in your repository.
