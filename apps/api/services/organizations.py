import re

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from db.base import new_uuid
from models.organization import Organization, OrganizationMember, OrgRole
from models.user import User


def slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "org"


async def _unique_slug(db: AsyncSession, base: str) -> str:
    slug = base
    n = 1
    while (await db.execute(select(Organization.id).where(Organization.slug == slug))).scalar_one_or_none():
        n += 1
        slug = f"{base}-{n}"
    return slug


async def ensure_personal_org(db: AsyncSession, user: User) -> Organization:
    """Idempotent: the user's first org (creating a personal one if none).

    Called at signup/invite and as the fallback when no X-Org-Id is sent."""
    row = (await db.execute(
        select(Organization)
        .join(OrganizationMember, OrganizationMember.organization_id == Organization.id)
        .where(OrganizationMember.user_id == user.id)
        .order_by(OrganizationMember.created_at)
        .limit(1)
    )).scalar_one_or_none()
    if row:
        return row

    org = Organization(
        id=new_uuid(),
        name=f"{user.name}'s Org",
        slug=await _unique_slug(db, f"personal-{user.id[:8]}"),
    )
    db.add(org)
    await db.flush()
    db.add(OrganizationMember(
        id=new_uuid(), organization_id=org.id, user_id=user.id, role=OrgRole.admin,
    ))
    await db.flush()
    return org
