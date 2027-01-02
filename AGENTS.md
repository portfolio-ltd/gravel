# Working on Gravel with a coding agent

Gravel is an open-source (Apache-2.0) desktop app. This file is for AI coding
agents working on this repository; Claude Code reads `CLAUDE.md`, which points
here.

## Layout

```
apps/desktop   Tauri 2 shell (Rust). Starts the local service, opens the window.
apps/api       FastAPI + SQLAlchemy 2 (async) + Alembic on SQLite. Python 3.12, uv, ruff, pytest.
apps/web       Next.js 15 App Router, exported as static files. Tailwind, React Query. Node 22, eslint, vitest.
apps/runtime   The runner (poll → check out → execute → push → report) and the `gravel` CLI.
docs/          Methodology, architecture, runner protocol, harnesses, knowledge map, loops.
site/          The landing page: static HTML and CSS, no build step. Screenshots live in site/images.
```

## How the pieces fit

- The shell (`apps/desktop/src-tauri/src/lib.rs`) picks a port, generates a
  token, starts `uvicorn main:app` from `apps/api` with `DATA_DIR`,
  `LOCAL_TOKEN`, `WEB_DIR` and `RUNTIME_PATH`, waits for `/health`, then loads
  `http://127.0.0.1:<port>/home` with `window.gravel = { apiUrl, token }`.
- The API serves the UI's static export (`apps/api/web_static.py`) and is the
  only process the window talks to.
- There is one local user and one workspace (`services/users.py local_user`,
  `dependencies.py`). Every `/api` call needs the launch token.
- For a CLI engine the API keeps one `gravel work` process alive
  (`services/local_runner.py`); with an API key the in-process executor
  (`services/agent.py`) runs stages.

## Before you change anything

- Read `docs/architecture.md` (data model, run lifecycle) and, for the part you
  touch, the matching doc: `docs/methodology.md`, `docs/runtime-protocol.md`,
  `docs/harnesses.md`, `docs/knowledge-map.md`, `docs/loops.md`.
- The orchestrator (`apps/api/services/orchestrator.py`) and the method
  (`apps/api/services/sdlc.py`) are the heart; changes there need tests in
  `apps/api/tests/`.

## Conventions

- **Say what you assumed.** If a requirement is unclear, take the sensible
  reading and state it in the PR, or ask when a wrong guess would be costly.
  The product's own engineers work by that rule (`services/sdlc.py`).
- **Schema changes** need an Alembic migration in `apps/api/alembic/versions/`
  (next number, `down_revision` set, `downgrade()` written, SQLite-safe via
  `batch_alter_table`) and the model, Pydantic schema and `apps/web/types/index.ts`
  updated together. The app runs migrations at startup (`db/migrate.py`); tests
  use `Base.metadata.create_all`, so run `alembic upgrade head` against a copy
  of a real `gravel.db` too.
- **The web UI is a static export.** No server components that fetch, no
  dynamic route segments (`[id]`): use a query parameter and `useSearchParams`
  inside `<Suspense>`. Pages are client components under `app/(app)/`; data
  access goes through hooks in `hooks/` using `apiFetch`.
- **Route order matters** in FastAPI: literal segments (`/knowledge/export`,
  `/stages/reorder`) before `/{id}` routes; `web_static.mount` stays last.
- **Bundle files** under `.gravel/` are read by agents that cannot click:
  plain markdown, no wikilinks, nothing that depends on the UI.
- Lint is strict (`npm run lint`, `ruff check`): no unused variables, no `l` as
  a variable name in Python (ruff E741).
- **Database sessions** come from the `DB` alias in `dependencies.py` (or
  `Depends(get_db, scope="function")`): the commit then happens before the
  response is sent. A plain `Depends(get_db)` commits after it, so the window
  can re-read data that is not saved yet. Commit explicitly before starting
  background work that opens its own session, and before a model call (SQLite
  has one writer).
- **Delete through the ORM** (`await db.delete(row)`), not with a bulk
  `delete()` statement: `db/cascade.py` applies the schema's `ON DELETE`
  rules on ORM deletes only (SQLite's own foreign-key enforcement is off).
- **The window is not a browser.** The webview shows no `confirm()`/`alert()`
  panel (`confirm` answers "Cancel"), cancels `<a download>` and has no second
  tab for `window.open`. Ask with the in-app confirmation dialog, save files
  through `/api/downloads/…`, and open stored files with
  `/api/artifacts/{id}/open`. What only the shell can do (macOS Dictation) the
  page asks for with a `gravel://…` request that `on_navigation` reads and
  cancels (`launch::shell_request`); there are no Tauri commands. What the
  shell tells the person (notifications, the number on the icon) it reads
  from the API (`GET /api/overview/notices`), not from the page, which is
  slowed down while the window is hidden.
- **No new dependencies** without a reason stated in the PR; every one ships
  inside the installer. The graph renderers (`components/graph/`) are
  hand-written SVG on purpose.
- Keep `CHANGELOG.md` (Unreleased) and the relevant `docs/` page in the same
  PR as the change.

## Checks that must pass (what CI runs)

```bash
cd apps/api && .venv/bin/ruff check . && .venv/bin/python -m pytest -q
cd apps/runtime && .venv/bin/python -m pytest -q
cd apps/web && npx tsc --noEmit && npm run lint && npm test && npm run build
cd apps/desktop/src-tauri && cargo test --lib
```

## Things that are easy to get wrong

- `apps/api/.venv` and `apps/runtime/.venv` are separate environments; the
  built-in runner runs with the API's Python and `apps/runtime` on `PYTHONPATH`.
- A `.env` file at the repository root is read by the API; an old one with
  `DATABASE_URL` set will point it at the wrong database.
- Apps opened from Finder get a bare `PATH`; the shell reads the login shell's
  `PATH` so `claude` and `codex` are found. Don't replace it with `which`.
- Never commit `.env`, `*.db`, `uploads/`, or build output (`apps/web/out`,
  `apps/desktop/build`, `src-tauri/target`).
