import asyncio

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from models.project import Project
from models.user import User
from schemas.project import ProjectCreate, ProjectUpdate
from services.github import normalize_repo


async def list_projects(db: AsyncSession, organization_id: str | None = None) -> list[Project]:
    q = (
        select(Project)
        .options(selectinload(Project.design_files), selectinload(Project.tasks))
        .order_by(Project.created_at.desc())
    )
    if organization_id:
        q = q.where(Project.organization_id == organization_id)
    result = await db.execute(q)
    return await mark_started(db, list(result.scalars().all()))


async def mark_started(db: AsyncSession, projects: list[Project]) -> list[Project]:
    """Tell each project whether work has started in it (Project.state reads this)."""
    if projects:
        from models.task import Task
        from models.task_run import TaskRun
        started = set((await db.execute(
            select(Task.project_id).join(TaskRun, TaskRun.task_id == Task.id)
            .where(Task.project_id.in_([p.id for p in projects])).distinct()
        )).scalars().all())
        for p in projects:
            p.has_runs = p.id in started
    return projects


async def get_project(db: AsyncSession, project_id: str, organization_id: str | None = None) -> Project | None:
    q = (
        select(Project)
        .options(
            selectinload(Project.design_files),
            selectinload(Project.tasks),
            selectinload(Project.changelog),
        )
        .where(Project.id == project_id)
    )
    if organization_id:
        q = q.where(Project.organization_id == organization_id)
    project = (await db.execute(q)).scalar_one_or_none()
    if project is not None:
        await mark_started(db, [project])
    return project


async def _check_workflow(db: AsyncSession, workflow_id: str | None, organization_id: str | None) -> None:
    if not workflow_id:
        return
    from models.workflow import Workflow
    found = (await db.execute(select(Workflow.id).where(
        Workflow.id == workflow_id, Workflow.organization_id == organization_id
    ))).scalar_one_or_none()
    if not found:
        raise HTTPException(status_code=400, detail="Workflow not found")


def _issues_repo(value: str | None) -> str | None:
    """'owner/repo' for the GitHub repository whose issues are imported; a 400 for anything else."""
    if not value:
        return None
    try:
        return normalize_repo(value)
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="The issues repository must be on GitHub, for example owner/repo or https://github.com/owner/repo",
        )


async def _local_folder(value: str | None) -> dict | None:
    """The checked folder when the project's code is on this computer; None for a GitHub address.

    A 400 with the reason when the folder cannot be used (services/local_repo.py).
    """
    from services import local_repo
    if not local_repo.is_local(value):
        return None
    try:
        return await asyncio.to_thread(lambda: local_repo.inspect(local_repo.resolve_folder(value or "")))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


async def create_project(db: AsyncSession, data: ProjectCreate, owner: User, organization_id: str | None = None) -> Project:
    folder = await _local_folder(data.repo_url)
    repo_url, default_branch = data.repo_url, data.default_branch
    if folder:
        repo_url = folder["path"]
        if "default_branch" not in data.model_fields_set:
            default_branch = folder["branch"]  # the branch the folder is on, unless one was asked for
    workflow_id = data.workflow_id
    await _check_workflow(db, workflow_id, organization_id)
    if not workflow_id and data.workflow_template:
        from services.sdlc import workflow_for_template
        workflow_id = (await workflow_for_template(db, data.workflow_template, owner.id, organization_id)).id
    p = Project(
        name=data.name, default_model=data.default_model, owner_id=owner.id,
        organization_id=organization_id,
        repo_url=repo_url, default_branch=default_branch,
        workflow_id=workflow_id,
        issues_repo=_issues_repo(data.issues_repo),
        post_issue_comments=data.post_issue_comments,
    )
    db.add(p)
    await db.flush()
    await db.refresh(p, attribute_names=["design_files"])
    return p


async def update_project(db: AsyncSession, project: Project, data: ProjectUpdate) -> Project:
    if "repo_url" in data.model_fields_set and not (data.repo_url or "").strip():
        project.repo_url = None  # sent empty: the project is no longer tied to a folder or repository
    elif data.repo_url is not None and data.repo_url != project.repo_url:
        folder = await _local_folder(data.repo_url)
        project.repo_url = folder["path"] if folder else data.repo_url
    if data.default_branch is not None:
        project.default_branch = data.default_branch
    if data.name is not None:
        name = " ".join(data.name.split())
        if not name:
            raise HTTPException(status_code=400, detail="A project needs a name")
        if len(name) > 200:
            raise HTTPException(status_code=400, detail="That name is too long (200 characters at most)")
        project.name = name
    if data.default_model is not None:
        project.default_model = data.default_model
    if "workflow_id" in data.model_fields_set and data.workflow_id != project.workflow_id:
        await _check_workflow(db, data.workflow_id, project.organization_id)
        await _guard_workflow_swap(db, project)
        project.workflow_id = data.workflow_id
    if "issues_repo" in data.model_fields_set:
        project.issues_repo = _issues_repo(data.issues_repo)
    if data.post_issue_comments is not None:
        project.post_issue_comments = data.post_issue_comments
    db.add(project)
    return project


async def _guard_workflow_swap(db: AsyncSession, project: Project) -> None:
    """No mid-flight workflow changes: block while tasks sit on stages."""
    from sqlalchemy import func

    from models.task import Task, TaskStatus
    in_flight = (await db.execute(
        select(func.count()).select_from(Task).where(
            Task.project_id == project.id,
            Task.workflow_stage_id.isnot(None),
            Task.status != TaskStatus.done,
        )
    )).scalar_one()
    if in_flight:
        raise HTTPException(
            status_code=409,
            detail=f"{in_flight} task(s) are mid-workflow — finish or retry them before changing the workflow.",
        )


async def delete_project(db: AsyncSession, project: Project) -> None:
    await db.delete(project)
