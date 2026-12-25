# The Gravel method

Gravel moves every task through a **workflow**: an ordered list of stages. Each
stage is executed by an AI engineer (or, for manual stages, by a person) and
may be followed by a human approval gate. The method is encoded in
`apps/api/services/sdlc.py`.

## Principles

1. **Decide, write it down, ask little.** An engineer decides what it can
   from the task, the comments, the repository and the project's knowledge,
   and lists each choice of its own under *Assumptions* in the document you
   approve, where a comment corrects it. It raises an *open question* only for
   what only you can know and what would be costly to guess wrong, never for
   something already answered, and a run holds a task up with three questions
   at most. Settings → AI engine → Questions turns questions off altogether.
   A task that fixes something that exists is treated as a fix, not as a new
   specification.
2. **Plans precede code.** Planning stages write prose plans — no code. Build
   stages implement the approved plan and don't add scope.
3. **Code is checked against the plan.** Review stages compare the change with
   the plan, the accepted decision records, the patterns the plan named, and
   the acceptance criteria.
4. **Knowledge compounds.** Accepted knowledge — decisions, patterns, glossary
   terms, runbooks, conventions — is handed to every run. Runs may propose up
   to three new entries; a person accepts or rejects them.
5. **Humans own the gates.** Approval points are part of the workflow
   definition, not an afterthought.

## Stage roles

A stage's *role* provides default instructions (used when the stage has no
custom instructions), declares which documents it produces, and controls how
its result is interpreted.

| Role | Documents | What it does |
|---|---|---|
| `analyze` | `analysis` | Judges intent, consistency and acceptance criteria (Clear / Needs work). Proposes missing criteria it can justify and records unknowns as questions. |
| `refine` | `spec` | Writes a spec with a narrative, a list of decisions (each with its source) and what is still open. Resolves a question only on a direct, specific answer. Returns the full criteria list. |
| `plan` | `plan`, `scenarios` | Summary, changes by area, risks table, decisions honored or needed, out of scope; plus a Gherkin feature with at least one scenario per criterion. |
| `build` | — | Implements the plan section by section with tests; addresses blocking review findings; never weakens a test. Pushes code and opens a PR. |
| `review` | `review` | Findings marked Blocking or Suggestion under plan adherence, decisions & patterns, acceptance coverage, quality, risks. Verdict `pass` or `changes_requested`. |
| `verify` | `verification` | Pass/Fail with evidence for every criterion. Verdict `pass` or `changes_requested`. |
| `deploy` | — | Ships the change by following the project's runbooks; reports the deployed URL. |
| `custom` | — | Your own instructions. Treated as code-writing for runtime push purposes. |

## Gates, questions and loops

- **Approval gate** (`requires_human_approval`): a completed run parks until a
  person approves. *Approve* advances; *Request changes* records the note as a
  comment and sends the task to the start of the loop the stage checks (or
  reruns the stage when it checks none).
- **Open-question gate** (`block_on_open_questions`): if blocking questions are
  still open when the stage completes, the run parks as `needs_human_input`.
  Approval is refused until every blocking question is answered, deferred or
  dismissed; approving then **reruns the stage** so the answers are used.
- **Loops** (`workflow_loops`): a named, bounded cycle from a start stage to a
  check stage, with an exit condition, a pass limit, an optional budget and a
  rule for running out. A failed run of the check stage — or a review/verify
  verdict of `changes_requested` — starts the next pass at the start stage. A
  loop is the only way a task goes back; a failed stage that checks no loop
  parks for a person. See [loops.md](loops.md).
- **Manual stages** (`is_ai_executable = false`) create a checkpoint run that
  parks immediately; approving means "a person did this".

## Acceptance criteria

Each task carries a checklist of criteria with a `source`: `human` or `ai`.
When a stage proposes a revised list, human-written criteria are kept verbatim
and only AI-written ones are replaced. Editing an AI criterion makes it human.

## Documents

Stage documents are versioned per kind (`analysis`, `spec`, `plan`,
`scenarios`, `review`, `verification`, `notes`). A human edit creates a new
version; nothing is overwritten. The latest version of each kind is handed to
later stages.

## Stage result contract

Every stage — in-process or in a runtime — reports one JSON object:

| Field | Meaning |
|---|---|
| `outcome` | `completed`, `needs_human_input`, `blocked` or `failed` |
| `summary` | What was done and how it was verified |
| `blocking_reason` | Why the engineer stopped (empty when completed) |
| `verdict` | `pass`, `changes_requested` or `none` (review/verify only) |
| `documents` | `[{kind, title, body}]` |
| `acceptance_criteria` | The complete revised list, or empty to leave unchanged |
| `open_questions` | `[{question, owner, options}]` — `options` are two to four short answers to pick from when the question is a choice between alternatives, otherwise empty |
| `resolved_questions` | `[{id, answer}]` — ids from `QUESTIONS.md`, answer cites its source |
| `knowledge` | `[{kind, title, body}]` — proposed entries |

## Templates

| Key | Stages |
|---|---|
| `spec-driven` | Analyze → Refine spec ◆ → Plan ◆❓ → Build → Review ↺Build → Verify ◆↺Build |
| `plan-build-review` | Plan ◆❓ → Build → Review ◆↺Build |
| `build-until-green` | Plan ◆❓ → Build → Test ↺Build (5 passes) → Review ◆↺Build |
| `fix-and-verify` | Build → Test ◆↺Build (5 passes) |
| `classic` | Groom ◆ → Build ◆ → Test ◆↺Build → Deploy |

◆ approval gate · ❓ blocks on open questions · ↺ checks a loop that starts at the named stage

A project's workflow can be changed whenever no engineer is working on it.
Tasks that are part-way through start again at the first stage of the new
workflow: their documents, answers, comments and code stay, what was waiting
(a gate, a queued run) is set aside, and their open questions no longer block.

Projects without a workflow use the built-in three-phase pipeline (grooming,
build, testing) with a gate after each phase.
