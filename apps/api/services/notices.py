"""What to tell the person while Gravel is not in front of them.

The desktop shell asks every few seconds (GET /overview/notices) and turns the
answer into system notifications and the number on the app's icon. Two things
are worth a notification: a run that now waits for the person (an approval, a
question, a stage that is stuck or failed) and a task that finished.

Waiting runs are read from the database and compared with the previous answer,
so whatever appears under "Needs your approval" is announced too, whichever
code path put it there. Finished tasks are reported by the orchestrator
(task_finished), which knows where the work went and what started next.

The list lives in memory: the shell starts this service, so they share a
lifetime, and nothing old is announced after a restart.
"""
from __future__ import annotations

import asyncio
import time
from collections import deque
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from models.task import Task, TaskStatus
from schemas.board import AttentionTaskOut

LOG_SIZE = 100
# A finished task is announced once its "done" is saved; one that never is (the request failed) is dropped
FINISH_WAIT_SECONDS = 120
REASON_LENGTH = 140


@dataclass(frozen=True)
class Notice:
    seq: int
    kind: str
    title: str
    body: str
    project_id: str
    task_id: str


@dataclass
class _Finished:
    task_id: str
    project_id: str
    body: str
    at: float


class _State:
    def __init__(self) -> None:
        self.seq = 0
        self.log: deque[Notice] = deque(maxlen=LOG_SIZE)
        self.waiting: set[str] | None = None  # run ids in the last answer; None until the first one
        self.finished: list[_Finished] = []
        self.lock = asyncio.Lock()


_state = _State()


def reset() -> None:
    """Forget everything (tests)."""
    global _state
    _state = _State()


def _stage(name: str | None) -> str:
    name = (name or "").strip()
    return name[:1].upper() + name[1:]


def _first_line(text: str | None) -> str:
    line = next((part.strip() for part in (text or "").splitlines() if part.strip()), "")
    return line if len(line) <= REASON_LENGTH else line[:REASON_LENGTH - 1].rstrip() + "…"


def waiting_notice(item: AttentionTaskOut) -> tuple[str, str, str]:
    """(kind, title, body) for a run that waits for the person."""
    where = f"{item.task_title} · {item.project_name}"
    stage = _stage(item.stage_name)
    staged = f"{stage}: {where}" if stage else where
    reason = _first_line(item.blocking_reason)
    if item.outcome == "needs_human_input":
        return "question", "An engineer needs your answer", where
    if item.outcome == "blocked":
        return "blocked", "An engineer is stuck", f"{staged}\n{reason}" if reason else staged
    if item.outcome == "failed":
        return "failed", "A stage failed", f"{staged}\n{reason}" if reason else staged
    return "approval", "Ready for your approval", staged


def finished_body(title: str, project_name: str, landed: dict | None, following: list[str]) -> str:
    """What happened to a finished task: where its code went and what started next."""
    parts = [f"{title} · {project_name}."]
    if landed and landed.get("landed"):
        parts.append(f"Merged into {landed.get('into') or 'the main branch'}.")
    elif landed and landed.get("reason"):
        parts.append("Its branch was not merged: open the task to see why.")
    if len(following) == 1:
        parts.append(f"Next: {following[0]}.")
    elif following:
        parts.append(f"{len(following)} more tasks started.")
    return " ".join(parts)


def task_finished(task, project, landed: dict | None, following: list) -> None:
    """Called by the orchestrator when it marks a task done. Announced by the
    next answer that finds the task saved as done."""
    into = {**landed, "into": project.default_branch or "main"} if landed else None
    _state.finished.append(_Finished(
        task_id=task.id, project_id=project.id, at=time.monotonic(),
        body=finished_body(task.title, project.name, into, [t.title for t in following]),
    ))
    del _state.finished[:-LOG_SIZE]  # nobody is asking (no shell): keep the list short


def _add(kind: str, title: str, body: str, project_id: str, task_id: str) -> None:
    _state.seq += 1
    _state.log.append(Notice(_state.seq, kind, title, body, project_id, task_id))


def wants_notices(user) -> bool:
    """Settings → Notifications. On unless the person switched it off."""
    return (getattr(user, "preferences", None) or {}).get("notifications") is not False


async def collect(db: AsyncSession, organization_id: str, user, after: int | None) -> dict:
    """Bring the list up to date and answer what is new since `after`."""
    from services.board import get_attention_tasks

    state = _state
    async with state.lock:
        waiting = await get_attention_tasks(db, organization_id)
        if state.waiting is not None:  # the first answer only takes stock
            for item in reversed(waiting):  # the list is newest first: announce in the order things happened
                if item.run_id not in state.waiting:
                    _add(*waiting_notice(item), item.project_id, item.task_id)
        state.waiting = {item.run_id for item in waiting}

        pending: list[_Finished] = []
        for done in state.finished:
            task = await db.get(Task, done.task_id)
            if task is not None and task.status == TaskStatus.done:
                _add("finished", "Task finished", done.body, done.project_id, done.task_id)
            elif task is not None and time.monotonic() - done.at < FINISH_WAIT_SECONDS:
                pending.append(done)  # marked done in a request that has not saved yet
        state.finished = pending

        new = [n for n in state.log if n.seq > after] if after is not None and wants_notices(user) else []
        return {"cursor": state.seq, "waiting": len(waiting), "notices": new}
