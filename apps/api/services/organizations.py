from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from db.base import new_uuid
from models.organization import Organization


async def local_org(db: AsyncSession) -> Organization:
    """The installation's one workspace, created on first use."""
    org = (await db.execute(select(Organization).order_by(Organization.created_at).limit(1))).scalar_one_or_none()
    if org is None:
        org = Organization(id=new_uuid(), name="Workspace", slug="workspace")
        db.add(org)
        await db.flush()
    return org
