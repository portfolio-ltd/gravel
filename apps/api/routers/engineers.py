from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

import services.engineer as eng_service
from dependencies import get_current_org, get_current_runtime, get_current_user, get_db
from models.engineer import EngineerRuntime
from models.organization import Organization
from models.user import User
from schemas.engineer import EngineerOut, EngineerUpdate, RuntimeOut

router = APIRouter(prefix="/engineers", tags=["engineers"])


@router.get("", response_model=list[EngineerOut])
async def list_engineers(db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    return await eng_service.list_engineers(db, organization_id=org.id)


@router.get("/{engineer_id}", response_model=EngineerOut)
async def get_engineer(engineer_id: str, db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    eng = await eng_service.get_engineer(db, engineer_id, organization_id=org.id)
    if not eng:
        raise HTTPException(404, "Engineer not found")
    return eng


@router.patch("/{engineer_id}", response_model=EngineerOut)
async def update_engineer(engineer_id: str, body: EngineerUpdate, db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    eng = await eng_service.update_engineer(db, engineer_id, organization_id=org.id, **body.model_dump(exclude_none=True))
    if not eng:
        raise HTTPException(404, "Engineer not found")
    return eng


@router.delete("/{engineer_id}", status_code=204)
async def delete_engineer(engineer_id: str, db: AsyncSession = Depends(get_db, scope="function"), current_user: User = Depends(get_current_user), org: Organization = Depends(get_current_org)):
    ok = await eng_service.delete_engineer(db, engineer_id, organization_id=org.id)
    if not ok:
        raise HTTPException(404, "Engineer not found")


@router.post("/runtimes/{runtime_id}/heartbeat", response_model=RuntimeOut)
async def runtime_heartbeat(
    runtime_id: str,
    db: AsyncSession = Depends(get_db, scope="function"),
    runtime: EngineerRuntime = Depends(get_current_runtime),
):
    if runtime.id != runtime_id:
        raise HTTPException(403, "Token does not match this runtime")
    rt = await eng_service.heartbeat(db, runtime_id)
    if not rt:
        raise HTTPException(404, "Runtime not found")
    return rt
