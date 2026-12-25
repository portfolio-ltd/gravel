"""PRD documents: CRUD, real LLM chat with apply-able edits, convert-to-tasks."""
import json
import logging
import re

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from config import settings
from db.base import new_uuid
from models.prd import PRD, PRDComment, PRDStatus
from models.project import Project
from models.task import Task, TaskPriority, TaskType
from models.task_run import CommentAuthorType
from models.user import User
from schemas.prd import PRDChatResponse, TaskDraft
from services import runners
from services.llm import call_llm, pick_provider
from services.token_usage import record_usage

logger = logging.getLogger(__name__)

BODY_CAP = 24_000  # chars of PRD body given to the model
HISTORY_LIMIT = 20  # most recent comments used as chat history

CHAT_CONTRACT = (
    'Return ONLY a JSON object (no markdown fences, nothing else) shaped like:\n'
    '{"reply": "<your conversational answer>",\n'
    ' "updated_body": "<the complete revised PRD markdown, or null if you are not proposing edits>"}'
)


async def list_prds(db: AsyncSession, organization_id: str, status: PRDStatus | None = None) -> list[tuple[PRD, int]]:
    q = (
        select(PRD, func.count(PRDComment.id))
        .outerjoin(PRDComment, PRDComment.prd_id == PRD.id)
        .where(PRD.organization_id == organization_id)
        .group_by(PRD.id)
        .order_by(PRD.updated_at.desc())
    )
    if status:
        q = q.where(PRD.status == status)
    return list((await db.execute(q)).all())


async def get_prd(db: AsyncSession, prd_id: str, organization_id: str) -> PRD | None:
    return (await db.execute(
        select(PRD)
        .where(PRD.id == prd_id, PRD.organization_id == organization_id)
        .options(selectinload(PRD.comments))
        .execution_options(populate_existing=True)
    )).scalar_one_or_none()


async def add_comment(db: AsyncSession, prd: PRD, body: str,
                      author_type: CommentAuthorType, author_id: str | None = None) -> PRDComment:
    comment = PRDComment(
        id=new_uuid(), prd_id=prd.id, author_id=author_id,
        author_type=author_type, body=body,
    )
    db.add(comment)
    await db.flush()
    return comment


async def chat(db: AsyncSession, prd: PRD, user: User, message: str, model: str | None) -> PRDChatResponse:
    keys = await runners.llm_keys(db, user)
    model = model or settings.DEFAULT_MODEL
    provider = pick_provider(keys, model)
    if provider is None:
        raise HTTPException(400, "PRD chat needs an AI engine. Choose one under Settings → AI engine.")

    # Save the human message BEFORE the call: a failed call loses nothing. Committed,
    # not just flushed: SQLite has one writer, and an open write here would block the
    # runner that answers (and every other save) for as long as the model takes.
    # A message sent again after a failed call is already the last thing said: keep one.
    earlier = list(prd.comments)
    last = earlier[-1] if earlier else None
    if last and last.author_type == CommentAuthorType.human and last.body == message:
        earlier = earlier[:-1]
    else:
        await add_comment(db, prd, message, CommentAuthorType.human, user.id)
        await db.commit()

    history = "\n\n".join(
        f"{'user' if c.author_type == CommentAuthorType.human else 'assistant'}: {c.body}"
        for c in earlier[-HISTORY_LIMIT:]
    )
    prompt = (
        "You are a product-requirements assistant. You are discussing and, when asked, "
        "editing the PRD below. When you propose edits, return the COMPLETE revised "
        "markdown body in updated_body — never a fragment.\n\n"
        f"# PRD: {prd.title}\n"
        + (f"Summary: {prd.summary}\n" if prd.summary else "")
        + f"\n## Current body\n{prd.body_markdown[:BODY_CAP]}\n"
        + f"\n## Conversation so far\n{history}\n"
        + f"\nuser: {message}\n\n{CHAT_CONTRACT}"
    )

    try:
        result = await call_llm(provider, model, keys, prompt, max_tokens=8000)
    except Exception as exc:
        logger.warning("PRD chat LLM call failed: %s", exc)
        raise HTTPException(502, f"LLM call failed: {exc}")

    reply, updated_body = _parse_chat_output(result.text)
    await add_comment(db, prd, reply, CommentAuthorType.ai)
    await record_usage(
        db, model=result.model, tokens_in=result.tokens_in, tokens_out=result.tokens_out,
        user_id=user.id, organization_id=prd.organization_id, prd_id=prd.id,
    )
    return PRDChatResponse(
        reply=reply, updated_body=updated_body,
        model=result.model, tokens_in=result.tokens_in, tokens_out=result.tokens_out,
    )


def _parse_chat_output(text: str) -> tuple[str, str | None]:
    """JSON contract with a plain-text fallback for misbehaving models."""
    cleaned = re.sub(r"```(?:json)?", "", text).strip()
    match = re.search(r"\{.*\}", cleaned, re.DOTALL)
    if match:
        try:
            data = json.loads(match.group(0))
            reply = data.get("reply")
            if isinstance(reply, str) and reply.strip():
                updated = data.get("updated_body")
                return reply, updated if isinstance(updated, str) and updated.strip() else None
        except json.JSONDecodeError:
            pass
    return text.strip(), None


async def import_file(db: AsyncSession, organization_id: str, user: User, filename: str, data: bytes) -> PRD:
    """A PRD from a file (.pdf, .md, .txt): its text becomes the body, its name the title."""
    from pathlib import Path

    from services.parser import read_prd_bytes
    text = read_prd_bytes(filename, data)
    if not text:
        raise HTTPException(422, "Gravel found no text in that file. A scanned PDF has none: "
                                 "use a PDF with text, or a markdown or text file.")
    title = re.sub(r"[-_]+", " ", Path(filename or "").stem).strip() or "Imported PRD"
    prd = PRD(id=new_uuid(), organization_id=organization_id, title=title[:300],
              body_markdown=text, created_by_user_id=user.id)
    db.add(prd)
    await db.flush()
    return prd


async def split(db: AsyncSession, prd: PRD, user: User, model: str | None) -> list[dict]:
    """Task drafts the AI engine reads out of the PRD body. Nothing is saved."""
    from services.parser import PRDParseError, clean_drafts, parse_prd_text
    keys = await runners.llm_keys(db, user)
    try:
        tasks, usage = await parse_prd_text(prd.body_markdown or prd.summary or prd.title,
                                            model or settings.DEFAULT_MODEL, keys)
    except PRDParseError as exc:
        raise HTTPException(exc.status, str(exc))
    await record_usage(
        db, model=usage.model, tokens_in=usage.tokens_in, tokens_out=usage.tokens_out,
        user_id=user.id, organization_id=prd.organization_id, prd_id=prd.id,
    )
    return clean_drafts(tasks)


async def convert(db: AsyncSession, prd: PRD, organization_id: str,
                  project_ids: list[str], drafts: list[TaskDraft]) -> int:
    """Create the kept drafts as tasks in each chosen project, after the tasks already
    there. Dependencies follow the drafts' refs; one that was not kept is dropped."""
    from services import task_graph
    from services.sdlc import merge_ai_criteria

    drafts = [d for d in drafts if d.title.strip()]
    if not project_ids or not drafts:
        raise HTTPException(400, "Choose at least one project and one task")

    projects = list((await db.scalars(
        select(Project).where(Project.id.in_(project_ids), Project.organization_id == organization_id)
    )).all())
    if len(projects) != len(set(project_ids)):
        raise HTTPException(404, "One or more projects not found")

    # depends_on by ref → 1-based place among the tasks being created (task_graph.link_by_index)
    place = {d.ref: i for i, d in enumerate(drafts, start=1) if d.ref is not None}
    links = [{"depends_on": [place[r] for r in d.depends_on if r in place]} for d in drafts]
    whole = f"From PRD: {prd.title}\n\n## Requirements\n{prd.body_markdown or prd.summary or ''}"

    created = 0
    for project in projects:
        max_pos = (await db.execute(
            select(func.coalesce(func.max(Task.position), -1)).where(Task.project_id == project.id)
        )).scalar_one()
        tasks = []
        for i, draft in enumerate(drafts):
            criteria = [c.strip() for c in draft.acceptance_criteria if c.strip()]
            tasks.append(Task(
                id=new_uuid(),
                project_id=project.id,
                title=draft.title.strip()[:300],
                # A drafted task carries its own description; a title typed by hand gets the PRD to work from
                description=(f"{draft.description.strip()}\n\nFrom PRD: {prd.title}"
                             if draft.description.strip() else whole),
                priority=_enum(TaskPriority, draft.priority, TaskPriority.medium),
                type=_enum(TaskType, draft.type, TaskType.feature),
                position=max_pos + 1 + i,
                acceptance_criteria=merge_ai_criteria(None, criteria) if criteria else None,
            ))
        db.add_all(tasks)
        await db.flush()
        task_graph.link_by_index(tasks, links)
        created += len(tasks)

    prd.status = PRDStatus.converted
    await db.flush()
    return created


def _enum(kind, value: str, default):
    try:
        return kind(value)
    except ValueError:
        return default
