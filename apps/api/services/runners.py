"""Runners: `gravel work` processes that do the AI work on this computer.

The app keeps one alive for the AI engine you chose (services/local_runner.py);
`gravel work` can also be started by hand. A runner registers with the app's
token, then speaks the runner protocol (poll → execute → report) with the
runner token it gets back. The work runs through the AI CLI you are signed in
to (Claude Code, Codex), so no API key is involved. A runner that stops
heartbeating counts as offline after RUNNER_STALE.

Model calls: with an AI CLI as the engine there may be no API key, so the
app's own model calls (PRD parsing and chat, code-map summaries) become
LlmJobs the runner answers (`llm_keys` + services/llm.py's "runner" provider).
"""
import asyncio
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from config import settings
from db.session import AsyncSessionLocal
from dependencies import hash_runtime_token
from models.engineer import Engineer, EngineerRuntime, EngineerStatus
from models.llm_job import LlmJob
from models.task import Task
from models.task_run import TaskRun
from models.user import User

RUNNER_STALE = timedelta(seconds=180)
EXECUTOR_PROVIDERS = {"claude-code": "anthropic", "codex": "openai"}


def _aware(dt: datetime | None) -> datetime | None:
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


def is_online(runtime: EngineerRuntime, now: datetime | None = None) -> bool:
    """Active, with a recent heartbeat."""
    if not runtime.is_active:
        return False
    beat = _aware(runtime.last_heartbeat_at) or _aware(runtime.started_at)
    return beat is not None and (now or datetime.now(timezone.utc)) - beat <= RUNNER_STALE


async def register(db: AsyncSession, user: User, organization_id: str, *, host_label: str, executor: str,
                   engineer_id: str | None = None, engineer_name: str | None = None) -> tuple[EngineerRuntime, Engineer, str]:
    """Create a runtime (and its engineer when needed). Returns (runtime, engineer, plaintext token)."""
    if executor not in EXECUTOR_PROVIDERS:
        raise HTTPException(400, f"Unknown executor '{executor}'. Use one of: {', '.join(EXECUTOR_PROVIDERS)}")
    host_label = (host_label or "This computer").strip()[:200]
    if engineer_id:
        engineer = (await db.execute(select(Engineer).where(
            Engineer.id == engineer_id, Engineer.organization_id == organization_id
        ))).scalar_one_or_none()
        if engineer is None:
            raise HTTPException(404, "Engineer not found")
    else:
        name = (engineer_name or host_label).strip()[:200]
        engineer = (await db.execute(select(Engineer).where(
            Engineer.organization_id == organization_id, Engineer.owner_id == user.id, Engineer.name == name
        ).order_by(Engineer.created_at))).scalars().first()  # engineers can be renamed to the same name
        if engineer is None:
            engineer = Engineer(
                name=name, template="fullstack", owner_id=user.id, organization_id=organization_id,
                model_provider=EXECUTOR_PROVIDERS[executor],
                model_name="",  # no model of its own: the stage's or the project's applies (llm.resolve_model)
            )
            db.add(engineer)
            await db.flush()

    # A runner starting under the same name retires the earlier registration
    # (a killed process never got to say goodbye)
    leftovers = (await db.execute(select(EngineerRuntime).where(
        EngineerRuntime.engineer_id == engineer.id, EngineerRuntime.host_label == host_label,
        EngineerRuntime.is_active.is_(True),
    ))).scalars().all()
    for old in leftovers:
        await stop(db, old)

    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    runtime = EngineerRuntime(
        engineer_id=engineer.id, host_label=host_label, owner_user_id=user.id, executor=executor,
        runtime_token_hash=hash_runtime_token(token), started_at=now, last_heartbeat_at=now, is_active=True,
        status_message=f"{host_label} ({executor})",
    )
    db.add(runtime)
    engineer.status = EngineerStatus.running
    await db.flush()
    return runtime, engineer, token


async def stop(db: AsyncSession, runtime: EngineerRuntime) -> None:
    """Retire a runtime: its token stops working and the run it held goes back in the queue."""
    runtime.is_active = False
    runtime.stopped_at = datetime.now(timezone.utc)
    runtime.runtime_token_hash = None
    if runtime.current_task_run_id:
        run = await db.get(TaskRun, runtime.current_task_run_id)
        if run and run.outcome is None:
            _requeue(run)
        runtime.current_task_run_id = None
    others = (await db.execute(select(EngineerRuntime.id).where(
        EngineerRuntime.engineer_id == runtime.engineer_id, EngineerRuntime.is_active.is_(True),
        EngineerRuntime.id != runtime.id,
    ))).first()
    if others is None:
        engineer = await db.get(Engineer, runtime.engineer_id)
        if engineer:
            engineer.status = EngineerStatus.stopped
    await db.flush()


def _requeue(run: TaskRun) -> None:
    run.claimed_at = None
    run.last_heartbeat_at = None
    run.engineer_id = None


async def recover(db: AsyncSession, *, restarted: bool = False) -> set[str]:
    """Put back runs whose worker is gone. Returns the projects that have such runs.

    A runner that stopped heartbeating (the app was quit mid-run, the process
    was killed) is retired and its run requeued. With `restarted`, runs the app
    itself was executing with an API key when it last stopped are requeued too.
    """
    now = datetime.now(timezone.utc)
    active = list((await db.execute(select(EngineerRuntime).where(EngineerRuntime.is_active.is_(True)))).scalars())
    given_back: set[str] = set()
    for runtime in active:
        if not is_online(runtime, now):
            if runtime.current_task_run_id:
                given_back.add(runtime.current_task_run_id)
            await stop(db, runtime)
    held = {r.current_task_run_id for r in active if r.is_active and r.current_task_run_id}
    rows = (await db.execute(
        select(TaskRun, Task.project_id).join(Task, Task.id == TaskRun.task_id).where(TaskRun.outcome.is_(None))
    )).all()
    projects: set[str] = set()
    for run, project_id in rows:
        if run.id in given_back:
            projects.add(project_id)
        elif run.claimed_at is not None and (run.id not in held if run.engineer_id else restarted):
            _requeue(run)
            projects.add(project_id)
    await db.flush()
    return projects


async def online_runner(db: AsyncSession, user_id: str) -> EngineerRuntime | None:
    rows = (await db.execute(select(EngineerRuntime).where(
        EngineerRuntime.owner_user_id == user_id, EngineerRuntime.is_active.is_(True),
    ))).scalars()
    now = datetime.now(timezone.utc)
    return next((r for r in rows if is_online(r, now)), None)


async def has_runner(db: AsyncSession, user_id: str) -> bool:
    """Has a runner ever registered? Then runs without an API key wait for it instead of producing placeholders."""
    return (await db.execute(select(EngineerRuntime.id).where(
        EngineerRuntime.owner_user_id == user_id
    ).limit(1))).first() is not None


def prefers_runner(user: User | None) -> bool:
    """The chosen AI engine is a CLI on this computer (preferences.runOn): runs wait
    for the runner and are never executed in the app with an API key."""
    return bool(user) and (user.preferences or {}).get("runOn") == "machine"


async def llm_keys(db: AsyncSession, user: User | None) -> dict:
    """The saved provider keys, plus {"runner": user_id} when a runner is online."""
    from services.users import get_plain_keys
    keys = dict(get_plain_keys(user)) if user else {}
    if user and await online_runner(db, user.id):
        keys["runner"] = user.id
    return keys


# ── LLM jobs ──────────────────────────────────────────────────────────────────

async def run_job(user_id: str, *, model: str, prompt: str, system: str | None,
                  json_schema: dict | None, max_tokens: int) -> LlmJob:
    """Queue a model call for the runner and wait for its answer.

    Uses its own sessions so the runner (another request) can see and claim
    the job while the caller's transaction is still open.
    """
    async with AsyncSessionLocal() as db:
        job = LlmJob(user_id=user_id, model=model, prompt=prompt, system=system,
                     json_schema=json_schema, max_tokens=max_tokens, status="pending")
        db.add(job)
        await db.commit()
        job_id = job.id
    deadline = asyncio.get_running_loop().time() + settings.RUNNER_JOB_TIMEOUT_SECONDS
    while asyncio.get_running_loop().time() < deadline:
        await asyncio.sleep(1)
        async with AsyncSessionLocal() as db:
            job = await db.get(LlmJob, job_id)
            if job is not None and job.status in ("done", "failed"):
                return job
    async with AsyncSessionLocal() as db:
        job = await db.get(LlmJob, job_id)
        if job is not None and job.status in ("pending", "claimed"):
            job.status = "failed"
            job.error = f"No answer from your runner within {settings.RUNNER_JOB_TIMEOUT_SECONDS}s"
            await db.commit()
        return job


async def claim_job(db: AsyncSession, runtime: EngineerRuntime) -> LlmJob | None:
    """The oldest pending job, if any."""
    q = (select(LlmJob).where(LlmJob.user_id == runtime.owner_user_id, LlmJob.status == "pending")
         .order_by(LlmJob.created_at).limit(1))
    job = (await db.execute(q)).scalar_one_or_none()
    if job is None:
        return None
    job.status = "claimed"
    job.runtime_id = runtime.id
    job.claimed_at = datetime.now(timezone.utc)
    runtime.last_heartbeat_at = job.claimed_at
    await db.flush()
    return job


async def complete_job(db: AsyncSession, runtime: EngineerRuntime, job_id: str, *, text: str | None,
                       error: str | None, tokens_in: int | None, tokens_out: int | None) -> LlmJob:
    job = await db.get(LlmJob, job_id)
    if job is None or job.runtime_id != runtime.id or job.status != "claimed":
        raise HTTPException(404, "Job not found for this runner")
    job.status = "failed" if error or not text else "done"
    job.result_text = text
    job.error = error or (None if text else "The runner returned no text")
    job.tokens_in, job.tokens_out = tokens_in, tokens_out
    job.completed_at = datetime.now(timezone.utc)
    await db.flush()
    return job
