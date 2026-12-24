from typing import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from config import settings
from db import cascade  # noqa: F401  (applies the schema's ON DELETE rules on every session)

# One writer at a time: a request that finds the database busy waits for it
# (seconds) instead of failing with "database is locked"
_connect_args: dict = {"timeout": 30} if settings.is_sqlite else {}

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.DEBUG,
    connect_args=_connect_args,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
    autocommit=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """One session per request, committed when the handler returns.

    Depend on it with `scope="function"` (dependencies.DB does): the commit then
    happens before the response goes out, so the window never re-reads data that
    is not saved yet and a failed save is never answered with a success. Events
    for open windows wait for the commit too.
    """
    from services import ws_manager
    async with ws_manager.held():
        async with AsyncSessionLocal() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise
