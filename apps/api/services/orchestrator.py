"""
Task-run orchestrator: the shared engine behind engineer runtimes and the
in-process agent loop.

Default lifecycle of a task (project without a custom workflow):
    grooming ──gate──▶ build ──gate──▶ testing ──gate──▶ done

Projects with a custom workflow (project.workflow_id set) instead move tasks
through a graph of user-defined stages; a run is a stage run iff
run.workflow_stage_id is set (its phase stays `build` — the only phase whose
git behavior is generically correct). A completed stage follows its success
edge (next_stage_id, else the next stage by order); a failed/blocked one its
rework edge. Non-AI stages become gated "checkpoint runs" born terminal. A
stop rule parks a task that keeps re-entering one stage without a human
approval, so a cyclic graph can't loop forever.

Tasks can depend on other tasks (services/task_graph.py): a task is queued
only once its dependencies are done, and finishing one releases its
dependents.

Every phase/stage executes as a TaskRun. Completion outcomes park the run
behind a human approval gate (approval_required=True) where configured;
approving advances. Pending runs are claimed either by the runner (via
/api/agent/poll-next-task) or by the in-process executor in services/agent.py
when no runner is online and the engine is an API key.
"""
import logging
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from db.base import new_uuid
from models.changelog import ChangelogEntry, ChangelogType
from models.engineer import Engineer, EngineerRuntime
from models.project import Project
from models.task import Task, TaskStatus
from models.task_run import (
    CommentAuthorType,
    TaskComment,
    TaskRun,
    TaskRunLog,
    TaskRunOutcome,
    TaskRunPhase,
)
from models.workflow import WorkflowLoop, WorkflowStage
from services import sdlc, ws_manager
from services.llm import resolve_model
from services.tasks import recalculate_progress

logger = logging.getLogger(__name__)

PHASE_ORDER = [TaskRunPhase.grooming, TaskRunPhase.build, TaskRunPhase.testing]

PHASE_COMPLETE = {
    TaskRunPhase.grooming: TaskRunOutcome.grooming_complete,
    TaskRunPhase.build: TaskRunOutcome.build_complete,
    TaskRunPhase.testing: TaskRunOutcome.testing_complete,
}

# Task board status while a phase is being worked on
PHASE_TASK_STATUS = {
    TaskRunPhase.grooming: TaskStatus.pending,
    TaskRunPhase.build: TaskStatus.in_progress,
    TaskRunPhase.testing: TaskStatus.qa,
}

_PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts"

OPEN_RUN_FILTER = TaskRun.outcome.is_(None)


def load_phase_instructions(phase: TaskRunPhase) -> str:
    path = _PROMPTS_DIR / f"{phase.value}.md"
    if path.exists():
        return path.read_text()
    return f"Complete the {phase.value} phase for this task."


def next_phase(phase: TaskRunPhase) -> TaskRunPhase | None:
    idx = PHASE_ORDER.index(phase)
    return PHASE_ORDER[idx + 1] if idx + 1 < len(PHASE_ORDER) else None


# ── Custom workflow stages ────────────────────────────────────────────────────

STAGE_COMPLETE_OUTCOMES = {
    TaskRunOutcome.grooming_complete,
    TaskRunOutcome.build_complete,
    TaskRunOutcome.testing_complete,
}


async def ordered_stages(db: AsyncSession, workflow_id: str) -> list[WorkflowStage]:
    result = await db.execute(
        select(WorkflowStage)
        .where(WorkflowStage.workflow_id == workflow_id)
        .order_by(WorkflowStage.stage_order, WorkflowStage.id)
    )
    return list(result.scalars().all())


def next_stage_of(stages: list[WorkflowStage], current: WorkflowStage) -> WorkflowStage | None:
    """Follow the success edge: the explicit next stage, else the next by order."""
    if current.next_stage_id:
        target = next((s for s in stages if s.id == current.next_stage_id), None)
        if target is not None:
            return target
    ids = [s.id for s in stages]
    idx = ids.index(current.id)
    return stages[idx + 1] if idx + 1 < len(stages) else None


def stage_task_status(stages: list[WorkflowStage], stage: WorkflowStage) -> TaskStatus:
    """Board status for a stage task: first → pending, last → qa, else in_progress."""
    ids = [s.id for s in stages]
    idx = ids.index(stage.id)
    if idx == 0:
        return TaskStatus.pending
    if idx == len(stages) - 1:
        return TaskStatus.qa
    return TaskStatus.in_progress


async def _stage_attempt_number(db: AsyncSession, task_id: str, stage_id: str) -> int:
    from sqlalchemy import func
    count = (await db.execute(
        select(func.count()).select_from(TaskRun).where(
            TaskRun.task_id == task_id, TaskRun.workflow_stage_id == stage_id
        )
    )).scalar_one()
    return count + 1


# Stop rule: entering the same stage this many times since a person last
# approved anything on the task parks it for a human instead.
MAX_STAGE_VISITS = 10


async def _visits_since_approval(db: AsyncSession, task_id: str, stage_id: str) -> int:
    from sqlalchemy import func
    last_approval = (await db.execute(
        select(func.max(TaskRun.approved_at)).where(TaskRun.task_id == task_id)
    )).scalar_one()
    # Loop passes are bounded by their loop's own max_iterations
    q = select(func.count()).select_from(TaskRun).where(
        TaskRun.task_id == task_id, TaskRun.workflow_stage_id == stage_id, TaskRun.loop_id.is_(None)
    )
    if last_approval is not None:
        q = q.where(TaskRun.started_at > last_approval)
    return (await db.execute(q)).scalar_one()


# ── Loop engineering ─────────────────────────────────────────────────────────

async def loops_of(db: AsyncSession, workflow_id: str) -> list[WorkflowLoop]:
    return list((await db.execute(
        select(WorkflowLoop).where(WorkflowLoop.workflow_id == workflow_id)
    )).scalars())


def _loop_context(loops: list[WorkflowLoop], prev: TaskRun | None, prev_stage: WorkflowStage | None,
                  target: WorkflowStage) -> tuple[WorkflowLoop | None, int | None]:
    """Which loop pass a run on `target` belongs to.

    A pass continues from stage to stage until the loop's check stage has
    run; reaching a loop's start stage from outside begins pass 1.
    """
    if prev is not None and prev.loop_id and prev_stage is not None:
        loop = next((x for x in loops if x.id == prev.loop_id), None)
        if loop is not None and prev_stage.id != loop.check_stage_id:
            return loop, prev.loop_iteration or 1
    starting = next((x for x in loops if x.entry_stage_id == target.id), None)
    if starting is not None:
        return starting, 1
    return None, None


async def loop_spend(db: AsyncSession, task_id: str, loop: WorkflowLoop) -> float:
    """Estimated cost of the current round of this loop (since its latest pass 1)."""
    from sqlalchemy import func

    from models.token_usage import TokenUsage
    round_start = (await db.execute(
        select(func.max(TaskRun.started_at)).where(
            TaskRun.task_id == task_id, TaskRun.loop_id == loop.id, TaskRun.loop_iteration == 1,
        )
    )).scalar_one()
    q = select(func.coalesce(func.sum(TokenUsage.cost_usd), 0.0)).join(
        TaskRun, TaskRun.id == TokenUsage.task_run_id
    ).where(TaskRun.task_id == task_id, TaskRun.loop_id == loop.id)
    if round_start is not None:
        q = q.where(TaskRun.started_at >= round_start)
    return float((await db.execute(q)).scalar_one() or 0.0)


async def loop_brief(db: AsyncSession, run: TaskRun) -> str | None:
    """LOOP.md for a run inside a loop: which pass, the exit condition, the role it plays."""
    if not run.loop_id:
        return None
    loop = await db.get(WorkflowLoop, run.loop_id)
    if loop is None:
        return None
    entry = await db.get(WorkflowStage, loop.entry_stage_id)
    check = await db.get(WorkflowStage, loop.check_stage_id)
    n = run.loop_iteration or 1
    lines = [
        f"# Loop: {loop.name}",
        "",
        f"This run is pass {n} of at most {loop.max_iterations} through the loop "
        f"'{entry.name if entry else '?'}' → '{check.name if check else '?'}'.",
        "",
        "## Exit condition",
        "",
        loop.goal or "The check stage passes.",
        "",
    ]
    if check is not None and run.workflow_stage_id == check.id:
        lines += [
            "## Your part: the check",
            "",
            "Report a completed outcome only if the exit condition holds. Otherwise report `failed` and say "
            "precisely what is still missing in the summary and blocking reason — that feedback starts the "
            "next pass.",
            "",
        ]
    else:
        lines += [
            "## Your part: work toward the exit condition",
            "",
            "The loop ends when the check stage confirms the exit condition.",
            "",
        ]
    if n > 1:
        lines += ["The previous pass fell short. Read the latest comments for the check's findings and "
                  "address every one before anything else.", ""]
    return "\n".join(lines)


async def enter_stage(
    db: AsyncSession, task: Task, stage: WorkflowStage,
    stages: list[WorkflowStage] | None = None,
    *, prev: TaskRun | None = None, prev_stage: WorkflowStage | None = None,
    loop: WorkflowLoop | None = None, iteration: int | None = None,
) -> TaskRun | None:
    """Move a task onto a workflow stage and create its run.

    AI-executable stages get a pending, claimable run. Non-AI stages get a
    "checkpoint run" born terminal and gated — it shows on the attention
    surface and approving it advances the task.

    The run is stamped with its loop pass: pass `loop`/`iteration` to start a
    pass explicitly, or `prev`/`prev_stage` (the run that led here) to carry
    the current pass along.
    """
    if await open_run(db, task.id):
        return None
    if stages is None:
        stages = await ordered_stages(db, stage.workflow_id)
    if loop is None:
        loop, iteration = _loop_context(await loops_of(db, stage.workflow_id), prev, prev_stage, stage)

    task.workflow_stage_id = stage.id
    task.status = stage_task_status(stages, stage)

    now = datetime.now(timezone.utc)
    attempt = await _stage_attempt_number(db, task.id, stage.id)
    looping = await _visits_since_approval(db, task.id, stage.id) >= MAX_STAGE_VISITS
    run = TaskRun(
        id=new_uuid(),
        task_id=task.id,
        phase=TaskRunPhase.build,
        workflow_stage_id=stage.id,
        attempt_number=attempt,
        loop_id=loop.id if loop else None,
        loop_iteration=iteration if loop else None,
        started_at=now,
    )
    parked = not stage.is_ai_executable or looping
    if parked:
        run.claimed_at = now
        run.completed_at = now
        run.outcome = TaskRunOutcome.needs_human_input
        run.approval_required = True
        run.blocking_reason = (
            f"Stop rule: '{stage.name}' was entered {MAX_STAGE_VISITS} times without your approval — "
            "check the workflow's edges, then approve to run it again"
        ) if looping else f"Manual stage '{stage.name}' — approve when the work is done"
    db.add(run)
    await db.flush()

    await ws_manager.broadcast(task.project_id, {
        "type": "task.updated",
        "task": {"id": task.id, "status": task.status.value},
    })
    if parked:
        await ws_manager.broadcast(task.project_id, {
            "type": "task_run.outcome",
            "run_id": run.id,
            "task_id": task.id,
            "outcome": run.outcome.value,
            "blocking_reason": run.blocking_reason,
        })
    return run


async def open_run(db: AsyncSession, task_id: str) -> TaskRun | None:
    result = await db.execute(
        select(TaskRun).where(TaskRun.task_id == task_id, OPEN_RUN_FILTER)
    )
    return result.scalars().first()


async def gated_run(db: AsyncSession, task_id: str) -> TaskRun | None:
    """Latest run awaiting human approval for this task, if any."""
    result = await db.execute(
        select(TaskRun)
        .where(
            TaskRun.task_id == task_id,
            TaskRun.approval_required.is_(True),
            TaskRun.approved_at.is_(None),
        )
        .order_by(TaskRun.started_at.desc())
    )
    return result.scalars().first()


async def create_phase_run(db: AsyncSession, task: Task, phase: TaskRunPhase) -> TaskRun | None:
    """Create a pending run for a phase unless the task already has an open one."""
    if await open_run(db, task.id):
        return None
    run = TaskRun(
        id=new_uuid(),
        task_id=task.id,
        phase=phase,
        started_at=datetime.now(timezone.utc),
    )
    db.add(run)
    await db.flush()
    return run


async def has_active_runtimes(db: AsyncSession, organization_id: str | None,
                              project_owner_id: str | None = None) -> bool:
    """Is a runner online (active and heartbeating) to take this project's runs?"""
    if not organization_id:
        return False
    result = await db.execute(
        select(EngineerRuntime)
        .join(Engineer, Engineer.id == EngineerRuntime.engineer_id)
        .where(Engineer.organization_id == organization_id, EngineerRuntime.is_active.is_(True))
    )
    return any(rt.online for rt in result.scalars())


async def claim_next_run(
    db: AsyncSession, engineer: Engineer, runtime: EngineerRuntime
) -> tuple[TaskRun, Task, Project] | None:
    """Hand the oldest unclaimed pending run (scoped to the engineer's org) to a runtime."""
    runtime.last_heartbeat_at = datetime.now(timezone.utc)  # polling is a sign of life
    if runtime.current_task_run_id:
        current = await db.get(TaskRun, runtime.current_task_run_id)
        if current and current.outcome is None:
            return None  # one task per runtime at a time
        runtime.current_task_run_id = None

    q = (
        select(TaskRun, Task, Project)
        .join(Task, Task.id == TaskRun.task_id)
        .join(Project, Project.id == Task.project_id)
        .outerjoin(WorkflowStage, WorkflowStage.id == TaskRun.workflow_stage_id)
        .where(
            Project.organization_id == engineer.organization_id,
            Project.organization_id.isnot(None),
            TaskRun.outcome.is_(None),
            TaskRun.claimed_at.is_(None),
            # Engineer targeting: unassigned stages (and phase runs) are
            # owner-wide claimable; assigned stages only by that engineer.
            (TaskRun.workflow_stage_id.is_(None))
            | (WorkflowStage.assigned_engineer_id.is_(None))
            | (WorkflowStage.assigned_engineer_id == engineer.id),
        )
        .order_by(TaskRun.started_at.asc())
        .limit(1)
    )
    row = (await db.execute(q)).first()
    if not row:
        return None

    run, task, project = row
    now = datetime.now(timezone.utc)
    run.engineer_id = engineer.id
    run.claimed_at = now
    run.last_heartbeat_at = now
    runtime.current_task_run_id = run.id
    if run.workflow_stage_id:
        stage = await db.get(WorkflowStage, run.workflow_stage_id)
        if stage:
            task.status = stage_task_status(await ordered_stages(db, stage.workflow_id), stage)
    else:
        task.status = PHASE_TASK_STATUS[run.phase]
    await db.flush()

    await ws_manager.broadcast(project.id, {
        "type": "task.updated",
        "task": {"id": task.id, "status": task.status.value},
    })
    return run, task, project


def build_task_bundle(task: Task, project: Project, engineer: Engineer | None,
                      comments: list[TaskComment], phase: TaskRunPhase,
                      stage: WorkflowStage | None = None,
                      stage_position: tuple[int, int] | None = None,
                      questions: str = "few") -> dict[str, str]:
    """The file set a runtime writes into its workspace before executing."""
    open_questions = "\n".join(
        f"- {c.body}" for c in comments if c.action_flag
    ) or "- None"
    comment_thread = "\n\n".join(
        f"## {c.author_type.value}\n{c.body}" for c in comments
    ) or "No comments yet."
    return {
        "TASK.md": (
            f"# {task.title}\n\n"
            f"Status: {task.status.value} · Priority: {task.priority.value} · Type: {task.type.value}\n\n"
            f"## Requirements\n{task.description or 'No description provided.'}\n\n"
            f"## Acceptance criteria\n{sdlc.render_criteria(task)}\n\n"
            f"## Flagged comments\n{open_questions}\n"
            + (f"\n## Source\n{task.external_url}\n" if task.external_url else "")
        ),
        "COMMENTS.md": comment_thread,
        "PROJECT_CONTEXT.md": (
            f"# Project: {project.name}\n\n"
            f"- Repository: {project.repo_url or 'not configured'}\n"
            + ("- Work inside the checkout you are started in and nowhere else on this computer: what you "
               "change there is committed to the task branch for you. Never create the project in another "
               "folder.\n" if project.repo_url else "")
            + f"- Default branch: {project.default_branch}\n"
            f"- Task branch: {task.branch_name or f'gravel/task-{task.id[:8]}'}\n"
            f"- Model: {resolve_model(stage, project)}\n"
            + (f"\n## Engineer skills\n{engineer.skills_markdown}\n" if engineer and engineer.skills_markdown else "")
        ),
        "STAGE_INSTRUCTIONS.md": _stage_instructions_doc(stage, stage_position, questions) if stage
        else f"{load_phase_instructions(phase)}\n\n{sdlc.question_rule(questions)}\n",
    }


def _stage_instructions_doc(stage: WorkflowStage, position: tuple[int, int] | None,
                            questions: str = "few") -> str:
    # Deliberately never falls back to the phase .md files — those describe
    # the fixed pipeline and would mislead a user-defined stage.
    header = f"# Stage: {stage.name}"
    if position:
        header += f" (step {position[0]}/{position[1]})"
    role = sdlc.role_of(stage)
    if stage.role and stage.role != "custom":
        header += f"\n\nRole: {role['label']} — {role['description']}"
    return f"{header}\n\n{sdlc.stage_instructions(stage, questions)}\n"


async def apply_outcome(
    db: AsyncSession,
    run: TaskRun,
    outcome: TaskRunOutcome,
    summary: str | None = None,
    blocking_reason: str | None = None,
    branch_name: str | None = None,
    pr_url: str | None = None,
    deploy_url: str | None = None,
    artifacts: "sdlc.StageArtifacts | None" = None,
) -> TaskRun:
    """Apply an agent-reported outcome: set gates, statuses, changelog, WS events."""
    task = await db.get(Task, run.task_id, options=[selectinload(Task.project)])
    project = task.project

    if artifacts is not None and not artifacts.empty:
        await sdlc.apply_artifacts(db, task, project, artifacts, run_id=run.id, stage_id=run.workflow_stage_id)
        await ws_manager.broadcast(project.id, {"type": "task.artifacts", "task_id": task.id})
    # A review or verification that asks for changes is a failed stage: it
    # follows the stage's loop back to its start.
    if artifacts is not None and artifacts.verdict == "changes_requested" and outcome in STAGE_COMPLETE_OUTCOMES:
        outcome = TaskRunOutcome.failed
        blocking_reason = blocking_reason or "Changes requested"

    now = datetime.now(timezone.utc)
    run.outcome = outcome
    run.summary = summary
    run.blocking_reason = blocking_reason
    run.completed_at = now

    if branch_name:
        task.branch_name = branch_name
    if pr_url:
        task.pr_url = pr_url
    if deploy_url:
        task.deploy_url = deploy_url

    changelog_msg: str | None = None

    if run.workflow_stage_id:
        # Flush first: the session runs autoflush=False, and enter_stage's
        # open-run guard must see this run's outcome as already set.
        await db.flush()
        changelog_msg = await _apply_stage_outcome(db, run, task, outcome, blocking_reason)
    elif outcome in (
        TaskRunOutcome.grooming_complete,
        TaskRunOutcome.build_complete,
        TaskRunOutcome.testing_complete,
    ):
        run.approval_required = True
        run.blocking_reason = blocking_reason or f"Awaiting approval: {run.phase.value} complete"
        changelog_msg = f"{run.phase.value.capitalize()} complete (awaiting approval): {task.title}"
    elif outcome in (TaskRunOutcome.needs_human_input, TaskRunOutcome.blocked):
        run.approval_required = True
        run.blocking_reason = blocking_reason or "Needs your input"
    elif outcome == TaskRunOutcome.failed:
        task.status = TaskStatus.pending
        changelog_msg = f"Failed ({run.phase.value}): {task.title}"

    if summary:
        db.add(TaskComment(
            id=new_uuid(),
            task_id=task.id,
            task_run_id=run.id,
            author_type=CommentAuthorType.ai,
            body=summary[:2000],
            action_flag="needs_review" if run.approval_required else None,
        ))

    if summary:
        from services.issues import schedule_issue_comment
        unit = run.phase.value.capitalize()
        if run.workflow_stage_id:
            stage_row = await db.get(WorkflowStage, run.workflow_stage_id)
            unit = stage_row.name if stage_row else "Stage"
        schedule_issue_comment(project, task, f"**{unit}** — `{run.outcome.value}`\n\n{summary[:3000]}")

    if changelog_msg:
        db.add(ChangelogEntry(
            project_id=project.id,
            message=changelog_msg,
            type=ChangelogType.changed,
        ))

    following: list[Task] = []
    if task.status == TaskStatus.done:
        following = await _task_done(db, task, project)

    # Release any runtime claim on this run
    rt_result = await db.execute(
        select(EngineerRuntime).where(EngineerRuntime.current_task_run_id == run.id)
    )
    for rt in rt_result.scalars():
        rt.current_task_run_id = None

    await db.flush()
    await db.refresh(project, ["tasks"])
    progress = await recalculate_progress(db, project)

    for moved in [task, *following]:
        await ws_manager.broadcast(project.id, {
            "type": "task.updated",
            "task": {"id": moved.id, "status": moved.status.value},
        })
    await ws_manager.broadcast(project.id, {"type": "agent.progress", "progress": progress})
    if changelog_msg:
        await ws_manager.broadcast(project.id, {
            "type": "changelog.added", "entry": {"message": changelog_msg},
        })
    if run.approval_required or outcome in (TaskRunOutcome.needs_human_input, TaskRunOutcome.blocked):
        await ws_manager.broadcast(project.id, {
            "type": "task_run.outcome",
            "run_id": run.id,
            "task_id": task.id,
            "outcome": outcome.value,
            "blocking_reason": run.blocking_reason,
        })
    return run


async def _apply_stage_outcome(
    db: AsyncSession, run: TaskRun, task: Task,
    outcome: TaskRunOutcome, blocking_reason: str | None,
) -> str | None:
    """Stage-run outcome semantics: review gates, loops, advancement.

    The caller (apply_outcome) has already set outcome/summary/completed_at
    and handles the epilogue (comment, changelog insert, claim release,
    progress recalc, project auto-QA, broadcasts).
    """
    stage = await db.get(WorkflowStage, run.workflow_stage_id)
    if stage is None:  # stage deleted mid-flight — park for a human
        run.approval_required = True
        run.blocking_reason = "This workflow stage no longer exists. Needs your attention."
        return None
    stages = await ordered_stages(db, stage.workflow_id)

    if outcome in STAGE_COMPLETE_OUTCOMES:
        if stage.block_on_open_questions:
            pending = await sdlc.open_blocking_questions(db, task.id)
            if pending:
                run.outcome = TaskRunOutcome.needs_human_input
                run.approval_required = True
                run.blocking_reason = (
                    f"{pending} open question{'s' if pending != 1 else ''} must be answered or deferred "
                    f"before '{stage.name}' can be approved — approving re-runs the stage with the answers"
                )
                return f"Stage '{stage.name}' waiting on open questions: {task.title}"
        if stage.requires_human_approval:
            run.approval_required = True
            run.blocking_reason = blocking_reason or f"Awaiting approval: stage '{stage.name}' complete"
            return f"Stage '{stage.name}' complete (awaiting approval): {task.title}"
        nxt = next_stage_of(stages, stage)
        if nxt is None:
            task.status = TaskStatus.done
            return f"Completed: {task.title}"
        await enter_stage(db, task, nxt, stages, prev=run, prev_stage=stage)
        return f"Stage '{stage.name}' complete: {task.title}"

    if outcome == TaskRunOutcome.needs_human_input:
        run.approval_required = True
        run.blocking_reason = blocking_reason or f"Stage '{stage.name}' needs your input"
        return None

    # failed / blocked → another pass of the loop this stage checks; without one, the person decides
    loop = next((x for x in await loops_of(db, stage.workflow_id) if x.check_stage_id == stage.id), None)
    if loop is not None:
        return await _iterate_loop(db, run, task, stage, stages, loop, outcome, blocking_reason)

    run.approval_required = True
    run.blocking_reason = blocking_reason or (
        f"Stage '{stage.name}' {outcome.value} (attempt {run.attempt_number}). Needs your attention."
    )
    return None


async def _iterate_loop(
    db: AsyncSession, run: TaskRun, task: Task, stage: WorkflowStage, stages: list[WorkflowStage],
    loop: WorkflowLoop, outcome: TaskRunOutcome, blocking_reason: str | None,
) -> str | None:
    """The loop's check failed: start another pass, or apply the exhaustion policy."""
    done = (run.loop_iteration or 1) if run.loop_id == loop.id else 1
    if run.loop_id != loop.id:  # reached the check from outside the loop — this was pass 1
        run.loop_id, run.loop_iteration = loop.id, 1
    await db.flush()
    spent = await loop_spend(db, task.id, loop) if loop.max_cost_usd else 0.0
    over_budget = loop.max_cost_usd is not None and spent >= loop.max_cost_usd
    entry = next((s for s in stages if s.id == loop.entry_stage_id), None)
    findings = (blocking_reason or run.summary or "").strip()

    if entry is not None and done < loop.max_iterations and not over_budget:
        task.rework_count += 1
        body = (f"Loop '{loop.name}': pass {done} of {loop.max_iterations} did not meet the exit condition. "
                f"Starting pass {done + 1} at '{entry.name}'.")
        if loop.carry_feedback and findings:
            body += f"\n\nFindings from '{stage.name}':\n{findings}"
        db.add(TaskComment(id=new_uuid(), task_id=task.id, task_run_id=run.id,
                           author_type=CommentAuthorType.ai, body=body))
        await enter_stage(db, task, entry, stages, loop=loop, iteration=done + 1)
        return f"Loop '{loop.name}' pass {done} fell short — starting pass {done + 1}: {task.title}"

    why = (f"its ${loop.max_cost_usd:.2f} budget is used (${spent:.2f})" if over_budget
           else f"{done} of {loop.max_iterations} passes ran")
    if loop.on_exhausted == "proceed":
        db.add(TaskComment(
            id=new_uuid(), task_id=task.id, task_run_id=run.id, author_type=CommentAuthorType.ai,
            body=(f"Loop '{loop.name}' stopped — {why} without meeting the exit condition. "
                  "The loop is set to proceed, so the task moves on."
                  + (f"\n\nOpen findings from '{stage.name}':\n{findings}" if findings else "")),
        ))
        nxt = next_stage_of(stages, stage)
        if nxt is None:
            task.status = TaskStatus.done
            return f"Loop '{loop.name}' exhausted — proceeding, completed: {task.title}"
        await enter_stage(db, task, nxt, stages, prev=run, prev_stage=stage)
        return f"Loop '{loop.name}' exhausted — proceeding: {task.title}"

    run.approval_required = True
    run.blocking_reason = (
        f"Loop '{loop.name}' stopped — {why} without meeting the exit condition"
        + (f" ({loop.goal})" if loop.goal else "")
        + ". Approve to run another round, or request changes."
        + (f" Last findings: {findings}" if findings else "")
    )
    return f"Loop '{loop.name}' exhausted — waiting for you: {task.title}"


async def land_task_branch(db: AsyncSession, task: Task, project: Project) -> dict | None:
    """A task is done and its code is on a task branch in a folder on this
    computer: bring it into the project's main line there, so the folder holds
    the finished work and the next task starts from it. A fast-forward only
    (services/local_repo.py land); when that is not possible the branch stays as
    it is and a comment says how to merge it. GitHub projects have a pull request
    for this, so nothing happens there.
    """
    import asyncio

    from services import local_repo
    if not local_repo.is_local(project.repo_url):
        return None
    branch = task.branch_name or f"gravel/task-{task.id[:8]}"
    into = project.default_branch or "main"
    result = await asyncio.to_thread(local_repo.land, project.repo_url, branch, into)
    if result["already"] or not (result["landed"] or result["reason"]):
        return result  # nothing new to say: merged before, or the task changed no code
    if result["landed"]:
        body = f"The work is in `{into}` now: `{branch}` was merged into `{into}` in {project.repo_url}."
        db.add(ChangelogEntry(project_id=project.id, type=ChangelogType.changed,
                              message=f"Merged into {into}: {task.title}"))
    else:
        body = (f"The work is on branch `{branch}` in {project.repo_url}. It was not merged into `{into}`: "
                f"{result['reason']}. To merge it yourself: `git merge {branch}` in that folder.")
    db.add(TaskComment(id=new_uuid(), task_id=task.id, author_type=CommentAuthorType.ai, body=body))
    await db.flush()
    return result


async def _task_done(db: AsyncSession, task: Task, project: Project) -> list[Task]:
    """A task was just marked done. Bring its code into the folder's main line,
    start what follows, and note it for the person (services/notices.py).

    What follows: the tasks that waited on this one; when there are none and
    the project keeps going, its next unstarted task. So one finished task
    starts one task in a project that keeps going. Returns the tasks that started.
    """
    from services import notices
    from services.task_graph import release_dependents, start_next

    landed = await land_task_branch(db, task, project)
    following = await release_dependents(db, task)
    if not following:
        following = [t for t in [await start_next(db, project)] if t]
    notices.task_finished(task, project, landed, following)
    return following


async def approval_blocker(db: AsyncSession, run: TaskRun) -> str | None:
    """Why this gated run can't be approved yet, or None."""
    if not run.workflow_stage_id:
        return None
    stage = await db.get(WorkflowStage, run.workflow_stage_id)
    if stage is None or not stage.block_on_open_questions:
        return None
    pending = await sdlc.open_blocking_questions(db, run.task_id)
    if pending:
        return (f"{pending} blocking question{'s' if pending != 1 else ''} still open — "
                "answer, defer or dismiss them first")
    return None


async def advance_after_approval(db: AsyncSession, run: TaskRun, note: str | None = None) -> TaskRun:
    """Human approved a gated run — unlock it and queue the next phase."""
    now = datetime.now(timezone.utc)
    run.approved_at = now
    run.approval_required = False
    if (run.blocking_reason or "").startswith("Awaiting approval"):
        run.blocking_reason = None  # it is no longer waiting

    task = await db.get(Task, run.task_id, options=[selectinload(Task.project)])
    project = task.project

    if note:
        db.add(TaskRunLog(id=new_uuid(), task_run_id=run.id, message=f"Approved: {note}", level="info"))

    if run.workflow_stage_id:
        await db.flush()  # the stop rule counts visits since this approval
        await _advance_stage_after_approval(db, run, task, project)
        await db.flush()
        return run

    # A parked needs_human_input / blocked run re-queues the same phase;
    # a completed phase advances to the next one.
    if run.outcome in (TaskRunOutcome.needs_human_input, TaskRunOutcome.blocked):
        target_phase = run.phase
    else:
        target_phase = next_phase(run.phase)

    if target_phase is None:
        await _finish_task(db, task, project)
    else:
        await create_phase_run(db, task, target_phase)

    await db.flush()
    return run


async def _advance_stage_after_approval(db: AsyncSession, run: TaskRun, task: Task, project: Project) -> None:
    stage = await db.get(WorkflowStage, run.workflow_stage_id)
    if stage is None:  # stage deleted while gated — drop the task back to pending
        task.workflow_stage_id = None
        task.status = TaskStatus.pending
        return
    stages = await ordered_stages(db, stage.workflow_id)

    # Approving a parked AI-stage run means "unblock, run it again";
    # approving a checkpoint (non-AI stage) means "human did the work, advance".
    parked = run.outcome in (TaskRunOutcome.needs_human_input, TaskRunOutcome.blocked, TaskRunOutcome.failed)
    if parked and stage.is_ai_executable:
        # An exhausted loop's check: approving starts a fresh round at the loop's start
        loop = await db.get(WorkflowLoop, run.loop_id) if run.loop_id else None
        if loop is not None and loop.check_stage_id == stage.id and run.outcome != TaskRunOutcome.needs_human_input:
            entry = next((s for s in stages if s.id == loop.entry_stage_id), None)
            if entry is not None:
                await enter_stage(db, task, entry, stages, loop=loop, iteration=1)
                return
        await enter_stage(db, task, stage, stages, loop=loop, iteration=run.loop_iteration if loop else None)
        return

    nxt = next_stage_of(stages, stage)
    if nxt is None:
        await _finish_task(db, task, project)
    else:
        await enter_stage(db, task, nxt, stages, prev=run, prev_stage=stage)


async def _finish_task(db: AsyncSession, task: Task, project: Project) -> None:
    """Mark a task done with the full changelog/progress/auto-QA epilogue."""
    task.status = TaskStatus.done
    db.add(ChangelogEntry(
        project_id=project.id,
        message=f"Completed: {task.title}",
        type=ChangelogType.added,
    ))
    await db.flush()
    following = await _task_done(db, task, project)
    await db.refresh(project, ["tasks"])
    progress = await recalculate_progress(db, project)
    for moved in [task, *following]:
        await ws_manager.broadcast(project.id, {
            "type": "task.updated", "task": {"id": moved.id, "status": moved.status.value},
        })
    await ws_manager.broadcast(project.id, {"type": "agent.progress", "progress": progress})
