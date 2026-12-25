# Runner protocol

A runner is a worker that claims task runs from the local service, does the
work in a git checkout, and reports a structured result. The built-in runner is
`gravel work` (`apps/runtime`), which the app starts for the AI CLI you choose;
any program that speaks this protocol can be a runner.

## Authentication

A runner registers with `POST /api/runners/register`, authenticated with the
app's launch token (`GRAVEL_TOKEN`, or `connection.json` in the data folder),
and receives a one-time **runtime token** it sends as
`Authorization: Bearer <token>` on every call below. The request is
`{"host_label": "This computer", "executor": "claude-code" | "codex"}`; the
runner shows up under Engineers with that name, and registering the same name
again retires the earlier registration.

Stopping the runner revokes the token and puts its unfinished run back in the
queue. The app does the same for a runner that stops sending heartbeats, and
for every runner left over from a previous launch.

## Endpoints

| Method & path | Purpose |
|---|---|
| `POST /api/engineers/runtimes/{runtime_id}/heartbeat` | Runtime liveness |
| `POST /api/agent/poll-next-task` | Claim the oldest pending run (one at a time) |
| `POST /api/agent/task-runs/{run_id}/heartbeat` | Run liveness while working |
| `POST /api/agent/task-runs/{run_id}/logs` | `{message, level}` — appears in the run timeline |
| `POST /api/agent/task-runs/{run_id}/outcome` | Report the result (once per run) |
| `POST /api/agent/poll-next-job` | Claim a model call the app wants answered by the AI CLI |
| `POST /api/agent/jobs/{job_id}/result` | `{text, error, tokens_in, tokens_out}` |
| `POST /api/agent/runner/stop` | Go offline (the claimed run is re-queued) |

### Poll response

```json
{
  "task_run": {"id": "…", "phase": "build", "workflow_stage_id": "…", "attempt_number": 1, …},
  "task": {"id": "…", "title": "…", "description": "…", "branch_name": null, …},
  "project": {"id": "…", "repo_url": "https://github.com/acme/web", "default_branch": "main", …},
  "workflow_stage": {"name": "Plan", "role": "plan", "produces": ["plan", "scenarios"],
                     "is_first": false, "is_last": false, "requires_human_approval": true},
  "bundle": {"TASK.md": "…", "STAGE_INSTRUCTIONS.md": "…", "docs/PLAN.md": "…", …},
  "model": "claude-haiku-5-5",
  "model_provider": "anthropic"
}
```

An empty poll returns `{"task_run": null, …}`.

`model` is the model resolved for this run — the stage's model, else the
engineer's, else the project's default, else `DEFAULT_MODEL` — and
`model_provider` is the provider that serves it. Runners should run the task
on that model and report it in the outcome's `model` field. A runner whose AI
CLI cannot serve `model_provider` (Claude Code asked for an OpenAI model, for
example) uses its own model and says so in the run log. Usage reported by a
runner is recorded as `runner/<model>` and shown at API prices: the outcome's
`cost_usd` when the AI CLI reports one (Claude Code does), otherwise an
estimate from the token counts. With a subscription sign-in nothing is billed
per token, so the figure measures usage, not a charge.

### Outcome payload

```json
{
  "outcome": "build_complete | needs_human_input | blocked | failed",
  "summary": "…",
  "blocking_reason": "…",
  "branch_name": "gravel/task-1a2b3c4d",
  "pr_url": "https://github.com/acme/web/pull/42",
  "deploy_url": null,
  "tokens_in": 12000, "tokens_out": 3400, "model": "claude-opus-5-5", "cost_usd": 0.31,
  "verdict": "pass | changes_requested",
  "documents": [{"kind": "plan", "title": "Plan", "body": "…"}],
  "acceptance_criteria": ["…"],
  "open_questions": [{"question": "…", "owner": "…", "options": ["…", "…"]}],
  "resolved_questions": [{"id": "…", "answer": "…"}],
  "knowledge": [{"kind": "decision", "title": "…", "body": "…"}]
}
```

Workflow stage runs report `build_complete` for any successful stage; runs of
the built-in pipeline report the phase's own `*_complete` outcome. Every
structured field is optional: a runner that sends only `outcome` and `summary`
works.

## The `.gravel/` bundle

The runtime writes the bundle into `<repo>/.gravel/` and adds `/.gravel/` to
the clone's `.git/info/exclude`, so bundle files are never committed and the
project's own `.gitignore` is untouched. Paths that would escape `.gravel/`
are ignored.

```
.gravel/
  TASK.md                 title, requirements, acceptance criteria, source issue
  STAGE_INSTRUCTIONS.md   stage name, role, instructions (+ grounding guidance)
  LOOP.md                 only inside a workflow loop: the pass, the exit condition, this run's part
  COMMENTS.md             the task's comment thread
  PROJECT_CONTEXT.md      repo, branches, resolved model, engineer skills
  KNOWLEDGE.md            accepted decisions, patterns, glossary, runbooks, conventions,
                          wiki pages ([[wikilinks]] flattened to text)
  LINKS.md                the project's and the task's external links (designs, tickets,
                          dashboards, specs), when any exist
  QUESTIONS.md            open / answered / deferred questions with ids
  CODE_MAP.md             the repository's code graph: overview, stack, commands, the
                          modules this task likely touches and the decisions that
                          mention them (when the project has a mapped repo)
  SUBAGENTS.md            the subagents this run can delegate to, and how to route work
  HARNESS.md              the agent harness that wrapped the run: its limits and extra
                          instructions (docs/harnesses.md)
  harness.json            executor settings from the harness: max_turns, allowed_tools,
                          disallowed_tools, test_gate, max_review_rounds
  claude/agents.json      subagent definitions for the stage's role (`claude --agents`)
  claude/settings.json    test-gate Stop hook (`claude --settings`), code-writing runs only
  claude/test_gate.py     the hook: runs the project's test commands once before the
  claude/test_gate.json   run may finish and feeds failures back
  OUTPUT_CONTRACT.md      how to report the result
  docs/ANALYSIS.md        latest stage documents, when they exist
  docs/SPEC.md
  docs/PLAN.md
  docs/SCENARIOS.feature
  docs/REVIEW.md
  docs/VERIFICATION.md
  output/                 the engineer writes its result here
```

Only the Claude Code executor uses `claude/` and `harness.json`; set
`GRAVEL_CLAUDE_SUBAGENTS=false` or `GRAVEL_CLAUDE_TEST_GATE=false` on the
runtime to turn either off. A harness's turn limit applies as `--max-turns`
unless the runtime's own `GRAVEL_CLAUDE_MAX_TURNS` is lower; its tool lists
become `--allowedTools` / `--disallowedTools`. The gate blocks at most once per
run (it lets the run finish when it is already continuing because of the gate)
and skips commands whose tool isn't installed.

### Reporting from the workspace

An engineer reports by writing `.gravel/output/result.json` (the contract
above, with `outcome` = `completed | needs_human_input | blocked | failed`) and
ending its final message with the same JSON. Long documents may instead be
written as files named after their kind — `.gravel/output/plan.md`,
`review.md`, `scenarios.feature`, … — which take precedence over inline
documents of the same kind.

## Git behaviour

- Every workflow stage works on the task branch (`gravel/task-<id8>` unless the
  task already has one). If the branch exists on `origin`, the runtime
  continues from it, so review and verify see what build pushed.
- Only **code-writing roles** (`build`, `custom`, and the built-in pipeline's
  build and testing phases) commit and push. Analyze, refine, plan, review, verify and deploy
  only read the repository and send documents back to Gravel.
- A pull request is opened (or reused) after a successful build that pushed.
- When `repo_url` is a folder on the runner's computer (an absolute path
  instead of a GitHub address), the runner clones that folder, pushes the task
  branch back into it and opens no pull request. When the task is done, the
  API merges that branch into the project's default branch inside the folder
  (`services/local_repo.py` `land`): a fast-forward only, so nothing is
  rewritten. When that is not possible the branch stays as it is and a comment
  on the task says how to merge it.
- A project with neither a folder nor a repository gets one the first time a
  runner takes a run of it: a new Git repository under `~/Gravel/<project
  name>` (`PROJECTS_DIR` changes the place). Projects that runners already
  worked on are left as they are.
