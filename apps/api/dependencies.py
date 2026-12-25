import hashlib
import secrets
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from config import settings
from db.session import get_db
from models.engineer import EngineerRuntime
from models.organization import Organization
from models.user import User

bearer = HTTPBearer(auto_error=False)


def hash_runtime_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def is_local_token(token: str | None) -> bool:
    """The desktop app starts the API with a random token and hands it to its own
    window and runner; nothing else on the machine (or a web page) knows it. With
    no token configured (development), every local caller is accepted."""
    if not settings.LOCAL_TOKEN:
        return True
    return bool(token) and secrets.compare_digest(token, settings.LOCAL_TOKEN)


async def get_current_runtime(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    db: Annotated[AsyncSession, Depends(get_db, scope="function")],
) -> EngineerRuntime:
    """Authenticate a runner by the token it got when it registered."""
    if not credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    result = await db.execute(
        select(EngineerRuntime).where(
            EngineerRuntime.runtime_token_hash == hash_runtime_token(credentials.credentials),
            EngineerRuntime.is_active.is_(True),
        )
    )
    runtime = result.scalar_one_or_none()
    if not runtime:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid runtime token")
    return runtime


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    db: Annotated[AsyncSession, Depends(get_db, scope="function")],
) -> User:
    """Gravel is a single-person desktop app: every authorized call acts as the local user."""
    from services.users import local_user
    if not is_local_token(credentials.credentials if credentials else None):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    return await local_user(db)


async def get_current_org(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db, scope="function")],
) -> Organization:
    """The workspace every project, workflow and tag belongs to."""
    from services.organizations import local_org
    return await local_org(db)


CurrentUser = Annotated[User, Depends(get_current_user)]
DB = Annotated[AsyncSession, Depends(get_db, scope="function")]
CurrentOrg = Annotated[Organization, Depends(get_current_org)]
