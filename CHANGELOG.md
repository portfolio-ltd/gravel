# Changelog

All notable changes to Gravel are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/) (pre-1.0: minor versions may break).

## [Unreleased]

## [0.5.1]

### Changed

- Updates of the packages Gravel is built on: FastAPI 0.170 and the Anthropic
  and OpenAI client libraries in the local API; Radix, TanStack Query and
  lucide-react in the window. Nothing on screen changes, and the requests
  Gravel sends to an AI service with your API key are the same as before.

### Fixed

- **Getting started on Home pointed at the wrong button.** The step "Add a
  task and start it" told you to press Run engineers, a button that is on the
  project page. It now points at the box at the top of Home and its Start
  button, and shows Open projects only when a task was added without being
  started. The "How Gravel works" walkthrough names both ways to start.

## [0.5.0]

### Added

- **Gravel tells you when it needs you.** While its window is not in front,
  Gravel sends a system notification when a stage is ready for your approval,
  an engineer needs an answer or is stuck, a stage fails, or a task is
  finished (with where the work went and what started next). Clicking one
  opens that task. The number on Gravel's icon shows how many runs wait for
  you. Settings → AI engine → **Notifications** switches the notifications
  off; the number stays.
- **Keep going.** A project can start its next task by itself: switch on
  **Keep going** in the project's Settings tab and, when a task finishes, the
  next task that has not started begins, in the order of the task list. One
  finished task starts one task, each still stops for your approvals, and
  tasks you stopped part-way are left alone. Off unless you switch it on.

### Changed

- **The box on Home starts the work.** In "Ask your engineers", the main
  button and ⌘↵ now add the task and put an engineer on it (**Start**).
  **Add to backlog** (⇧⌘↵) only adds it. Before, the short way only added the
  task and nothing worked on it.

### Upgrading

- This version changes the data folder (one new column). An older version of
  Gravel cannot open the folder afterwards; the daily backups are the way back.

## [0.4.1]

### Changed

- **Engineers ask far less.** A stage used to turn every unknown into a
  question, and a later stage could ask the same thing again in other words.
  Now an engineer decides what it can and lists what it assumed in the
  document you approve; it asks only what only you can know and what would be
  costly to guess wrong, never something already answered, and a run holds a
  task up with three questions at most (more than that are recorded and wait
  for nobody). Settings → AI engine → **Questions** switches questions off
  altogether: engineers then always decide and note their assumptions.
- **A fix does not need a spec.** A task that fixes or adjusts something that
  exists is treated as a fix in every workflow, and the new **Fix and verify**
  workflow (Build → Test until green → your look) has no spec and no plan to
  approve.
- **A project's workflow can be changed at any time an engineer is not
  working.** Tasks that are part-way through start again at the first stage of
  the new workflow; their documents, answers, comments and code stay, and open
  questions no longer block. Before, the change was refused until every
  started task was finished.
- **Finished work reaches the folder.** When a task of a local-folder project
  is done, its branch is merged into the project's default branch in the
  folder (a fast-forward only), so the folder holds the finished work and the
  next task starts from it. When that is not possible (the default branch
  moved on, or files changed in the folder would be overwritten) the branch is
  left as it is and a comment on the task says how to merge it.
- **A project without code gets a folder.** The first time an engineer works
  on a project that has neither a folder nor a repository, Gravel creates a
  Git repository for it under `~/Gravel/<project name>` and works there.
  Before, the work happened in a throwaway checkout and the next task started
  from nothing. Projects engineers already worked on are left alone: connect
  their folder on the Code tab.
- **Voice input uses macOS Dictation.** In the desktop app a microphone button
  starts the system's Dictation in the text box next to it (the same as Edit →
  Start Dictation) in place of the window's own speech recognition, which did
  not start on some Macs.
- The menu shows all seven pages. The **More** button is gone.
- The search box opens the search in its place, with the results below it;
  ⌘K still opens it in the middle of the window.
- The Code tab of a project without code has the field to connect a folder or
  repository, instead of pointing to Settings.
- The project's name on a task panel opens the project.

### Fixed

- A project's progress counted only at the moment a task changed status, so
  adding a task to a finished project still showed 100%. It is counted from
  the tasks now.

## [0.4.0]

One way to do each thing. Five overlapping features became single ones; the
database is migrated when the app starts (Alembic `003`).

### Changed

- **Projects have no phase.** The Setup → Running → QA → Review → Done →
  Deployed label and its **Advance** button are gone. A project shows where it
  stands from its tasks: No tasks, Not started, In progress or Done. Run
  engineers works whenever a task can start.
- **One way from a PRD to tasks.** A PRD file added to a project becomes a PRD
  under PRDs, and tasks always come from the same "Turn into tasks" dialog. It
  drafts whole tasks (description, priority, type, acceptance criteria, what
  each waits for), lets you keep, rename or add to them, and creates them
  after the tasks already there. Before, a file on a project gave full tasks
  and replaced unstarted ones, while the PRDs page gave bare titles with the
  whole PRD pasted into each.
- **The model is set in two places, not three.** A run uses the stage's model
  if the stage sets one, otherwise the project's. Engineers no longer have a
  model or a provider.
- **Going back is always a loop.** A stage's "rework target" and "attempts"
  are gone. Existing ones were converted to loops with the same start, check
  and limit; a stage that already checked a loop keeps that loop, which is
  what ran. Request changes sends a task to the start of the loop its stage
  checks, or repeats the stage when it checks none. The built-in templates
  describe every cycle as a loop.
- **One word for each thing.** The AI worker is an engineer; what does the
  thinking is the AI engine. "Agent" and "runner" no longer appear on screen,
  apart from the harness editor, where "main agent" and "subagent" are Claude
  Code's own terms. Messages that said "a human" or "a person" say "you".
- A model reads up to 60,000 characters of a PRD when it drafts tasks (was
  8,000, after which the rest was silently left out).

### Removed

- API: `POST /api/projects/{id}/advance`, `POST /api/agent/parse`, PRD files on
  `POST /api/files/upload` (use `POST /api/prds/import`), `status` and
  `prd_file_path` on projects (there is a read-only `state`), `model_provider`
  and `model_name` on engineers, `rework_target_stage_id` and
  `max_rework_attempts` on workflow stages. `POST /api/prds/{id}/split` returns
  task drafts and `POST /api/prds/{id}/convert` takes them.

### Fixed

- A project whose tasks had all finished was moved to "QA" by itself, and from
  then on a finished task no longer started the tasks that waited for it.

## [0.3.3]

### Added

- The macOS build can be signed with a Developer ID and notarized. With
  `APPLE_SIGNING_IDENTITY` set, the staging step signs the bundled Python's
  binaries (Tauri signs only the shell), and `npm run verify:mac` in
  `apps/desktop` reports whether a build would pass Gatekeeper. Builds without
  a certificate are ad-hoc signed as before. CONTRIBUTING describes the steps.
- The desktop app declares that it uses the microphone and speech
  recognition, which macOS requires before it will ask for permission.
  Without the declaration voice input could not start in the app at all. The
  microphone button is also on the first-run box and the add-task field, and
  stays visible with an explanation when dictation is unavailable.
- A task's title and description can be edited in its panel, tags can be
  created and deleted from the tag picker, and a saved API key can be removed
  under Settings → AI engine.
- PRD files can be PDFs: their text is read before the tasks are drafted.
- Exports (KNOWLEDGE.md, the Obsidian vault) are saved into your Downloads
  folder and the app says so, with a button that shows the file. Evidence
  files open in their default app; file types that could run something are
  only shown in their folder.

### Changed

- The sidebar has seven entries instead of thirteen: Home, Projects, Knowledge
  and Settings, with Board, PRDs and Workflows under More. Pages that belong
  together are tabs on one page: Workflows · Loops · Harnesses, Knowledge ·
  Map, Settings · Engineers · GitHub. Every page is still there, at the same
  address, and in search (⌘K).
- "Integrations" is called **GitHub**, and says what the connection is used
  for: importing issues and mapping private repositories. Cloning, pushing
  and pull requests use this computer's own git and GitHub CLI sign-in.
- Splitting a PRD into tasks needs an AI engine. Without one it now says so
  instead of adding made-up sample tasks, and parsing again no longer deletes
  tasks that work has started on.
- A model that belongs to another provider than the one answering is replaced
  by that provider's default model, instead of the request failing.
- An engineer can be left without a model: it then uses the stage's or the
  project's.
- Tag names are compared without regard to case, and a task needs a title.

### Fixed

- Every "Are you sure?" in the desktop app. The window has no built-in
  confirm box, so deleting a project, workflow, loop, harness, PRD or
  knowledge entry, and several other actions, silently did nothing. They now
  ask in a dialog of the app's own.
- Export buttons did nothing in the desktop window (it does not download
  files); see Added.
- A change could be shown before it was saved: the app answered, and told
  other open views, a moment before the database write finished, so a quick
  reload could show the old state.
- Deleting something left its related rows behind (a deleted project's tasks
  and knowledge, a deleted tag still attached to tasks, a deleted engineer
  still assigned to stages). Deletes now follow the rules in the schema, and
  leftovers from earlier versions are cleared at startup.
- With the engine set to "API key" and no key saved, tasks waited forever for
  a runner if one had ever connected; they now give sample output as the
  screen says. Tasks that waited for a key or an engine start once it is set.
- "Run engineers" restarted a task that was waiting for your approval, and a
  restarted task kept its old approval request.
- A task now opens from a project's task list and from a link on the map;
  map links to knowledge entries and PRDs led to pages that do not exist.
- Clearing a project's repository address had no effect; a new task could be
  placed on top of an existing one in the list; a board for a project that
  does not exist was shown empty instead of "not found".
- Reordering tasks on the all-projects board mixed up the order across
  projects; the first-run box could create the same project twice.
- A PRD chat message sent again after a failed answer was stored twice.
- A runner's result in an unexpected shape no longer loses the whole run.
- Lists refresh after changes that used to need a reload (new tasks after a
  PRD is split, your name on Home, a task deleted in another view).
- Wording left from the hosted version ("organization", "runtime image").

## [0.3.2]

### Changed

- The third API-key provider is **Grok** (xAI), not Groq. Settings → AI engine
  takes an xAI key (made at console.x.ai), and the model lists offer Grok 4.7
  and Grok 4.3 in place of Llama 3.3 on Groq. Costs use xAI's list prices. A
  Groq key saved earlier is no longer used and is dropped the next time keys
  are saved; a stage, engineer or project still set to a Llama model needs
  another model picked. A runner reads an xAI key from `XAI_API_KEY`.
- Icons come from lucide-react 1.x (was 0.468). About half of the icons the
  app uses are drawn a fraction of a pixel differently; none moved or changed
  meaning. lucide 1.0 dropped brand marks, so the GitHub and Figma icons are
  now local copies of the outlines the app already showed
  (`apps/web/components/icons/Brand.tsx`).
- Minor and patch updates of the web UI's packages (Radix, TanStack Query,
  date-fns, React 19.3, postcss, autoprefixer, vitest).

### Fixed

- Saving an API key failed with "Failed to save API keys" in every version
  since 0.2.0 (the save request answered with a server error), so the API-key
  engine could not be set up from the app. Keys save again, and saving one key
  keeps the others that are already stored.

## [0.3.1]

### Fixed

- The window that offers an update opened with keyboard focus on **Skip this
  version**, so pressing Enter dismissed that version. Focus now starts on
  **Upgrade**, moves to **Open installer** once the download is ready, and is
  on **Later** when the release has no installer for your computer.

## [0.3.0]

### Added

- Updates. When Gravel opens it asks GitHub whether a newer version has been
  published. If one has, a window shows its release notes with three choices:
  **Upgrade** downloads the installer for your computer into Downloads, checks
  it against the size and SHA-256 GitHub publishes, and opens it; **Later**
  asks again the next time you open Gravel; **Skip this version** stays quiet
  until the version after. After an update, "What's new" shows that version's
  notes once. Settings → Your data → Updates has the version you are running,
  a Check now button and a switch that turns the automatic check off; the
  account menu has Check for updates too. The check reads GitHub's public
  release list and sends nothing about you, your computer or your work.
  Version 0.2.0 has no update check, so the step from 0.2.0 is a manual
  download.
- Open questions come with answers to choose from. When a stage raises a
  question that is a choice between alternatives, it lists two to four short
  options; the question card shows them and one click fills the answer. A
  question without options has a "Suggest options" button that asks the AI
  engine for them. Writing your own answer works as before.
- A project can start from a folder on this computer, not only from GitHub.
  Type the folder's path in the first-run box, the new-project dialog or the
  project's settings: Gravel checks that it is a Git repository, maps its code
  (modules, stack, commands, an overview) into the context every run gets, and
  engineers work in their own copy on a task branch that lands back in the
  folder. Nothing in your working copy is touched and no pull request is opened.
- Home asks once where the daily backups should go, instead of leaving the
  choice only under Settings → Your data.
- Rename a project: the pencil beside its name, or Rename in the project's
  "…" menu.
- Onboarding. A six-step "How Gravel works" walkthrough opens on first launch
  and stays in the account menu. Home has a getting-started checklist that
  ticks itself off as you choose an engine, create a project, run a task and
  finish one. The project page says what to do next, and its buttons, tabs
  and phases explain themselves when you rest the pointer on them.

### Changed

- Work done through Claude Code or Codex now shows a cost. It used to be
  recorded at $0 because your own sign-in pays for it; it is now shown at API
  prices, using Claude Code's own figure for the run when it reports one. With
  a subscription this measures usage, it is not a charge. The Home card is
  called "AI cost this week", and a loop's budget now counts this work too.
  Usage recorded before this change stays at $0.

- The backup folder you choose must be inside your home folder, Gravel's data
  folder, or on an external or network drive. The path is resolved (`~`, `..`
  and links) before it is checked, and a saved folder that is not allowed is
  ignored in favour of the default.
- A repository counts as GitHub only when its host is exactly `github.com`.
  An address that merely contains that text, or a `git@` address on another
  host, is no longer read as a GitHub repository.
- Every uploaded file is written, read and deleted through one check that
  resolves the path and keeps it inside the uploads folder.

### Fixed

- Times read back from the database carry their time zone. Before, "raised 6
  hours ago" could appear on something that had just happened, off by your
  distance from UTC.

## [0.2.0]

Gravel is now a desktop app for one person. There is no account, no server to
run and no sign-in: open the app and your work stays on your computer.

### Added

- Desktop app (Tauri 2) for macOS, with Windows and Linux builds configured.
  The macOS build is ad-hoc signed (not notarized), so a downloaded copy opens
  after one approval under System Settings → Privacy & Security.
  The shell starts a local service on `127.0.0.1` behind a token generated at
  each launch, and only Gravel's own pages load in the window.
- AI engines: Claude Code or Codex through the CLI already signed in on your
  computer (no API key), or an Anthropic, OpenAI or Groq key. The app starts
  and stops its own runner for the engine you pick.
- First run in one box: what to build, an optional GitHub repository, and who
  does the work.
- Your data in one folder, with a daily database backup (the newest 14 kept)
  to a folder you choose under Settings → Your data.
- Spec-driven delivery: Analyze → Refine spec → Plan → Build → Review → Verify,
  with approval gates, open-question gates and a bounded rework loop; editable
  workflows on a canvas, with loops and stop rules.
- Task dependencies, a code graph of an existing repository, project knowledge
  with wikilinks and a map, agent harnesses (subagents, test gate, limits),
  GitHub Issues import, PRDs with AI chat and task splitting, a usage ledger.
- Nothing is lost when the app quits during a run: the run goes back to the
  queue and starts again at the next launch, and a runner that stops
  responding is replaced.
- `gravel` command line that talks to the running app: `projects`, `tasks`,
  `gates`, `approve`, `reject`, `work`.
