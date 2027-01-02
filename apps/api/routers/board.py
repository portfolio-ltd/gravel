from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

import services.board as board_svc
from dependencies import get_current_org, get_current_user, get_db
from models.organization import Organization
from models.user import User
from schemas.board import AttentionTaskOut, BoardOut, NoticesOut, RunningRunOut, WorkspaceMetrics

router = APIRouter(tags=["board"])


@router.get("/board", response_model=BoardOut)
async def get_board(
    project_id: str | None = Query(None),
    db: AsyncSession = Depends(get_db, scope="function"),
    current_user: User = Depends(get_current_user),
    org: Organization = Depends(get_current_org),
):
    return await board_svc.get_board(db, org.id, project_id)


@router.get("/projects/{project_id}/board", response_model=BoardOut)
async def get_project_board(project_id: str, db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    from services.projects import get_project
    if not await get_project(db, project_id, organization_id=org.id):
        raise HTTPException(404, "Project not found")
    return await board_svc.get_board(db, org.id, project_id)


@router.get("/overview/attention-tasks", response_model=list[AttentionTaskOut])
async def attention_tasks(db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    return await board_svc.get_attention_tasks(db, org.id)


@router.get("/overview/notices", response_model=NoticesOut)
async def notices(after: int | None = Query(None, ge=0), db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    """For the desktop shell: what to announce since `after`, and how many runs wait for the person.
    Without `after` it only answers where the list stands now, so a launch announces nothing old."""
    from services import notices as notices_svc
    return await notices_svc.collect(db, org.id, current_user, after)


@router.get("/overview/metrics", response_model=WorkspaceMetrics)
async def workspace_metrics(db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    return await board_svc.get_metrics(db, org.id)


@router.get("/overview/running", response_model=list[RunningRunOut])
async def running_runs(db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    return await board_svc.get_running_runs(db, org.id)
