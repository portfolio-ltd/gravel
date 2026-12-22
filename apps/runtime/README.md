# Gravel runner and CLI

This package holds two things:

- **The runner** (`gravel work`): the worker behind an engineer in Gravel. The
  desktop app starts it for the AI engine you choose, so you rarely run it by
  hand.
- **The `gravel` command**: list projects and tasks, see what is waiting for
  you, approve or request changes from a terminal.

Both talk to the app running on this computer. The app writes where it listens
and its access token to `connection.json` in its data folder; the CLI reads
that file (or `GRAVEL_SERVER` and `GRAVEL_TOKEN`).

## Commands

```bash
pip install ./apps/runtime

gravel whoami                   # check the connection to the app
gravel projects
gravel tasks PROJECT_ID
gravel gates                    # runs waiting for you
gravel approve RUN_ID -m "ok"
gravel reject RUN_ID -m "the export must quote commas"

gravel work --executor claude-code      # or: codex
```

`gravel work` options: `--model`, `--name` (how the runner shows up under
Engineers; default the hostname), `--ssh` (clone GitHub repositories over SSH
with your own keys), `--workdir` (where task checkouts go), `--once` (take one
run, then exit).

## What a runner does

1. Registers with the app (`POST /api/runners/register`) and gets its own token.
2. Polls for a run (`POST /api/agent/poll-next-task`) and sends heartbeats.
3. Clones the project's repository and checks out the task branch, continuing
   from `origin`'s copy when it exists, so review and verify see what build
   pushed.
4. Writes the task bundle into `.gravel/` (excluded through
   `.git/info/exclude`, never committed): task, stage instructions, comments,
   project context, knowledge, questions, earlier stage documents, the code
   map and the output contract.
5. Runs the stage with `claude -p` or `codex exec`, using your own sign-in.
6. Collects the result from `.gravel/output/` (`result.json`, `<kind>.md`).
7. For code-writing stages only (`build`, `custom`): commits, pushes, and
   opens a pull request after a successful build.
8. Reports the outcome (`POST /api/agent/task-runs/{id}/outcome`).

Between runs it also answers the app's own model calls (planning a request,
drafting a PRD) with the same AI CLI, so no API key is needed.

When the runner stops, the app gives its unfinished run back to the queue. A
runner exits on its own when the app has been unreachable for about a minute.

Full protocol: [docs/runtime-protocol.md](../../docs/runtime-protocol.md).

## Settings

`gravel work` sets the connection and identity itself. The rest can be set with
environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `GRAVEL_CLAUDE_COMMAND` | `claude` | The Claude Code binary |
| `GRAVEL_CODEX_COMMAND` | `codex` | The Codex binary |
| `GRAVEL_CLAUDE_MAX_TURNS` | `0` | Turn limit for Claude Code (0 = none; a run still ends after 60 minutes) |
| `GRAVEL_CLAUDE_SUBAGENTS` | `true` | Pass the bundle's subagents to Claude Code |
| `GRAVEL_CLAUDE_TEST_GATE` | `true` | Run the project's tests before a code-writing run may finish |
| `GRAVEL_CODEX_SANDBOX` | `workspace-write` | `codex exec --sandbox` mode |
| `GRAVEL_CODEX_ARGS` | | Extra `codex exec` flags |
| `GRAVEL_GITHUB_TOKEN` | | Token for clone, push and pull requests; without it your own `git` and `gh` credentials are used |
| `GRAVEL_GIT_SSH` | `false` | Clone GitHub repositories over SSH |
| `GRAVEL_POLL_INTERVAL_SECONDS` | `5` | How often to ask for work |

## What the AI CLI can see

The agent runs as you, in the task checkout, with permission prompts turned
off. Before starting it the runner removes Gravel's own settings from its
environment (every `GRAVEL_*` variable, including the app's access token), so
an agent cannot approve its own gates through the API by reading its
environment. It still has your user account's file access: review the pull
request before merging, as you would for any contributor.

## Tests

```bash
cd apps/runtime
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -e ".[test]"
.venv/bin/python -m pytest -q     # uses real local git repositories, no network
```
