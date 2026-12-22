import json

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from config import settings
from models.user import User, UserRole
from schemas.user import ApiKeysIn, ApiKeysMasked

LOCAL_EMAIL = "you@gravel.local"


async def local_user(db: AsyncSession) -> User:
    """The one person this installation belongs to, created on first use."""
    user = (await db.execute(select(User).order_by(User.created_at).limit(1))).scalar_one_or_none()
    if user is None:
        import getpass
        try:
            name = getpass.getuser().replace(".", " ").replace("_", " ").title() or "You"
        except Exception:
            name = "You"
        user = User(name=name[:120], email=LOCAL_EMAIL, role=UserRole.admin)
        db.add(user)
        await db.flush()
        from services.organizations import ensure_personal_org
        await ensure_personal_org(db, user)
    return user


async def get_user(db: AsyncSession, user_id: str) -> User | None:
    return await db.get(User, user_id)


def _mask(key: str | None) -> str | None:
    if not key:
        return None
    if len(key) <= 8:
        return "••••"
    return key[:7] + "••••" + key[-4:]


def save_api_keys(user: User, keys: ApiKeysIn) -> None:
    raw = {}
    if keys.openai:
        raw["openai"] = keys.openai
    if keys.anthropic:
        raw["anthropic"] = keys.anthropic
    if keys.groq:
        raw["groq"] = keys.groq
    blob = json.dumps(raw).encode()
    user.api_keys_encrypted = settings.fernet.encrypt(blob).decode()


def get_masked_keys(user: User) -> ApiKeysMasked:
    if not user.api_keys_encrypted:
        return ApiKeysMasked()
    try:
        raw = json.loads(settings.fernet.decrypt(user.api_keys_encrypted.encode()))
        return ApiKeysMasked(
            openai=_mask(raw.get("openai")),
            anthropic=_mask(raw.get("anthropic")),
            groq=_mask(raw.get("groq")),
        )
    except Exception:
        return ApiKeysMasked()


def get_plain_keys(user: User) -> dict:
    """Returns decrypted keys — used internally by agent service only, never logged."""
    if not user.api_keys_encrypted:
        return {}
    try:
        return json.loads(settings.fernet.decrypt(user.api_keys_encrypted.encode()))
    except Exception:
        return {}
