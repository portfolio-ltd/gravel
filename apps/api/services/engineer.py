from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models.engineer import Engineer, EngineerRuntime, EngineerStatus


async def list_engineers(db: AsyncSession, organization_id: str | None = None) -> list[Engineer]:
    q = select(Engineer)
    if organization_id:
        q = q.where(Engineer.organization_id == organization_id)
    result = await db.execute(q)
    engineers = result.scalars().all()
    for eng in engineers:
        await db.refresh(eng, ["runtimes"])
        _update_status(eng)
    return list(engineers)


async def get_engineer(db: AsyncSession, engineer_id: str, organization_id: str | None = None) -> Engineer | None:
    q = select(Engineer).where(Engineer.id == engineer_id)
    if organization_id:
        q = q.where(Engineer.organization_id == organization_id)
    result = await db.execute(q)
    eng = result.scalar_one_or_none()
    if eng:
        await db.refresh(eng, ["runtimes"])
        _update_status(eng)
    return eng


async def update_engineer(db: AsyncSession, engineer_id: str, organization_id: str | None = None, **kwargs) -> Engineer | None:
    eng = await get_engineer(db, engineer_id, organization_id)
    if not eng:
        return None
    for k, v in kwargs.items():
        if v is not None:
            setattr(eng, k, v)
    await db.flush()
    return eng


async def delete_engineer(db: AsyncSession, engineer_id: str, organization_id: str | None = None) -> bool:
    eng = await get_engineer(db, engineer_id, organization_id)
    if not eng:
        return False
    await stop_engineer(db, engineer_id, organization_id)
    await db.delete(eng)
    await db.flush()
    return True


async def stop_engineer(db: AsyncSession, engineer_id: str, organization_id: str | None = None) -> bool:
    """Retire every runner of an engineer; the runs they held go back in the queue."""
    from services import runners
    eng = await get_engineer(db, engineer_id, organization_id)
    if not eng:
        return False
    for rt in eng.runtimes:
        if rt.is_active:
            await runners.stop(db, rt)
    eng.status = EngineerStatus.stopped
    await db.flush()
    return True


async def heartbeat(db: AsyncSession, runtime_id: str) -> EngineerRuntime | None:
    result = await db.execute(select(EngineerRuntime).where(EngineerRuntime.id == runtime_id))
    rt = result.scalar_one_or_none()
    if not rt:
        return None
    rt.last_heartbeat_at = datetime.now(timezone.utc)
    await db.flush()
    return rt


def _update_status(eng: Engineer) -> None:
    """Sync engineer status based on runtime health."""
    active = [r for r in eng.runtimes if r.is_active]
    if not active:
        if eng.status == EngineerStatus.running:
            eng.status = EngineerStatus.stopped
        return
    # A runner that stopped heartbeating is a closed laptop or a quit app, not a failure
    eng.status = EngineerStatus.running if any(r.online for r in active) else EngineerStatus.stopped
