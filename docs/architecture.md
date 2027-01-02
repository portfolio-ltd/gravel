# Architecture

Gravel is a desktop app for one person. Everything runs on that person's
computer:

```
apps/desktop   Tauri 2 shell (Rust): picks a port and a token, starts the service, opens the window
apps/api       FastAPI · SQLAlchemy 2 (async) · Alembic · SQLite. Also serves the UI.
apps/web       Next.js 15 App Router · Tailwind · React Query, exported as static files
apps/runtime   The runner (poll → check out → run the agent → push → report) and the gravel CLI
```

```
 Gravel window (system web view)
        │  http://127.0.0.1:<port>  +  launch token
        ▼
 Local service (apps/api) ── gravel.db, uploads, logs in the data folder
        │  starts and stops
        ▼
 Built-in runner (apps/runtime) ── runs `claude` or `codex` in task checkouts
```

## Starting up

1. The shell (`apps/desktop/src-tauri/src/lib.rs`) reads the login shell's
   `PATH`, picks a free port (47810 when free) and generates a token.
2. It starts `uvicorn main:app` with `DATA_DIR`, `LOCAL_TOKEN`, `SELF_URL`,
   `WEB_DIR` and `RUNTIME_PATH`, and shows a splash page.
3. The API runs migrations (`db/migrate.py`), creates the local user on first
   use, writes `connection.json` for the CLI, and starts the built-in runner if
   the chosen engine is an AI CLI (`services/local_runner.py`).
4. When `/health` answers, the window loads `/home`. The shell injects
   `window.gravel = { apiUrl, token }` before any page script runs
   (`apps/web/lib/connection.ts`).
5. While the app runs, the shell asks the API every five seconds what is new
   for the person (`GET /api/overview/notices`), shows it as system
   notifications when the window is not in front, and puts the number of
   waiting runs on the app's icon.
6. On quit the shell sends SIGTERM; the API stops the runner and removes
   `connection.json`.

Compiled Python files go to the operating system's cache folder
(`PYTHONPYCACHEPREFIX`), so nothing is written into the installed app.

## When something stops midway

- Stopping a runner puts the run it was working on back in the queue and
  revokes its token (`runners.stop`).
- At startup every runner from the previous launch is retired and its run
  re-queued (`runners.recover(restarted=True)`), so quitting during a run loses
  nothing but that run's progress.
- A watchdog (`main.watch`, every 30 seconds) retires runners that stopped
  sending heartbeats and restarts the built-in runner if it died.

## API layout

```
apps/api/
  main.py            app, startup/shutdown, request logging, router registration
  config.py          settings; DATA_DIR and what lives in it
  dependencies.py    the launch token check, the local user and workspace
  web_static.py      serves apps/web's static export
  db/migrate.py      Alembic upgrade at startup
  models/            SQLAlchemy models
  schemas/           Pydantic request/response models
  routers/           HTTP + WebSocket endpoints (all under /api, ws at /ws/{project_id})
  services/
    orchestrator.py  the run state machine: stages, gates, loops, bundle
    sdlc.py          the method: stage roles, templates, result contract, artifacts
    agent.py         in-process executor (API key or sample output) + drain loop
    local_runner.py  keeps `gravel work` alive for the chosen AI CLI
    runners.py       runner registration, liveness, and model calls answered by a runner
    backup.py        daily database backups
    llm.py           provider-neutral LLM calls (Anthropic / OpenAI / Grok / runner)
    issues.py        GitHub Issues import and comment-back
    harness.py       agent harnesses: templates and resolution
    subagents.py     the built-in harness and the .gravel/ files that render any harness
    knowledge_graph  wikilinks, slugs, the map, Obsidian export / markdown import
    code_graph.py    repository mapping (modules, imports, stack, commands)
    token_usage.py   usage ledger and price map
  alembic/versions/  migrations
```

## Data model

- **User** and **Organization** — exactly one of each: the person and their
  workspace. Everything below belongs to that workspace.
- **Project** — repo, default model, optional **Workflow**, optional GitHub
  `issues_repo`.
- **Workflow** → ordered **WorkflowStage**s (role, approval gate, open-question
  gate, AI/manual, success edge, assigned engineer, optional model — a run
  uses the stage's model, otherwise the project's — and optional **harness**)
  and **WorkflowLoop**s (start stage, check stage, pass limit, budget): the
  only way a task goes back.
- **AgentHarness** — subagents, routing per role, test gate, review
  rounds, turn and tool limits, extra instructions; one may be the default.
- **Task** — status, priority, type, `acceptance_criteria` (JSON checklist with
  human/ai source), current stage, branch/PR/deploy links, external issue link.
- **TaskRun** — one execution of a stage/phase: outcome, summary, gate state,
  attempt number, logs (**TaskRunLog**), evidence (**EvidenceArtifact**).
- **TaskComment** — human and AI discussion; `changes_requested` flags.
- **TaskDocument** — versioned stage documents (analysis, spec, plan,
  scenarios, review, verification, notes).
- **OpenQuestion** — question, owner, status (open/answered/deferred/dismissed),
  blocking flag, answer options (from the stage that raised it, or suggested
  on request), answer.
- **KnowledgeEntry** — workspace- or project-scoped decision / pattern / glossary /
  runbook / convention / wiki page with status proposed → accepted (decisions
  get numbers), a unique **slug** for `[[wikilinks]]`, and an optional parent.
- **ExternalLink** — a URL (docs, design, ticket, dashboard, repo, spec) attached
  to a project, task, PRD or knowledge entry.
- **CodeGraph** — one per project: modules, import edges, stack, commands.
- **Engineer** → **EngineerRuntime** (a runner: token hash, heartbeat, claim).
- **PRD**, **Tag**, **TokenUsage**, **ChangelogEntry**, integrations.

## Run lifecycle

```
enter_stage ──▶ TaskRun (pending)
                   │  claimed by the runner (poll) or the in-process drain
                   ▼
            apply_outcome
              ├─ persist artifacts (documents, criteria, questions, knowledge)
              ├─ verdict changes_requested ─▶ treated as failed
              ├─ complete ─▶ open blocking questions? ─▶ park (needs_human_input)
              │             approval gate?           ─▶ park (approval_required)
              │             otherwise                ─▶ enter next stage / done
              ├─ needs_human_input / blocked ─▶ park
              └─ failed ─▶ next pass of the stage's loop (within its limits) or park
approve ─▶ next stage (or rerun a parked AI stage)
reject  ─▶ request changes: comment + start of the stage's loop / rerun
```

Parked runs appear on Home, the Attention page, the board and the task panel,
and are announced by the shell (`services/notices.py`).

When a task is done (`orchestrator._task_done`) its branch is merged into the
folder's main line, the tasks that waited on it are queued, and, when there
are none and the project keeps going (`Project.keep_going`), its next
unstarted task is queued (`task_graph.start_next`).

## Real-time updates

The API broadcasts JSON events per project over `/ws/{project_id}`
(`task.updated`, `task.artifacts`, `task_run.outcome`, `agent.progress`,
`changelog.added`, `tasks.imported`, …); the UI invalidates the matching React
Query caches.

## Security model

- The service binds to `127.0.0.1` and every `/api` and `/ws` call needs the
  launch token (`dependencies.is_local_token`). With no token configured
  (development) any local caller is accepted.
- The window only navigates to the service's own origin; other links open in
  the browser (`launch::is_internal`).
- Provider keys and git tokens are Fernet-encrypted with `secret.key` in the
  data folder.
- Uploads get sanitized names inside the data folder and are only served
  through token-checked endpoints.
- Runner tokens are stored hashed and revoked on stop.
- The runner is started without the API's settings in its environment, and it
  removes every `GRAVEL_*` variable before starting an AI CLI
  (`executor.cli_env`), so an agent does not inherit the launch token. An agent
  still runs as the same OS user and could read `connection.json`; approval
  gates are a review step, not a sandbox.

## Updates

`services/updates.py` asks GitHub's public API for the repository's latest
release (`GET /api/updates`, answers cached for six hours) and compares its tag
with the version the shell reports (`window.gravel.version`). Nothing else is
sent, and with the "Check for updates" preference off the UI never calls it.
`POST /api/updates/download` streams the release's installer for this platform
into `~/Downloads`, accepts it only when its size and SHA-256 match what GitHub
publishes for the asset, and `POST /api/updates/open` opens it. Gravel does not
replace itself: the person quits and installs the new copy, and the data folder
is untouched. `GET /api/updates/notes` returns one version's release notes for
"What's new" after an update (`components/updates/Updates.tsx`; the last
version seen is a saved preference).

## The data folder

`gravel.db`, `uploads/`, `work/` (task checkouts), `backups/`, `api.log`,
`runner.log`, `secret.key` and `connection.json` (while the app runs).
macOS: `~/Library/Application Support/Gravel`; Windows: `%APPDATA%\Gravel`;
Linux: `~/.local/share/gravel`.
