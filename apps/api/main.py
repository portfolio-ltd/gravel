import logging
import os
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Import all models so Alembic/SQLAlchemy picks them up
import models  # noqa: F401
from config import settings
from db.session import engine
from routers import (
    agent,
    artifacts,
    backups,
    board,
    changelog,
    code_graph,
    downloads,
    engineers,
    files,
    harnesses,
    integrations,
    knowledge_map,
    links,
    prds,
    projects,
    runners,
    sdlc,
    tags,
    task_runs,
    tasks,
    updates,
    users,
    workflows,
    ws,
)
from version import VERSION

logging.basicConfig(
    level=logging.INFO,
    format='{"time":"%(asctime)s","level":"%(levelname)s","name":"%(name)s","msg":"%(message)s"}',
)
logger = logging.getLogger(__name__)


def _write_connection() -> None:
    """Tell the `gravel` CLI on this machine where the app listens (owner-readable only)."""
    import json
    path = settings.data_dir / "connection.json"
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as handle:
        json.dump({"server": settings.SELF_URL, "token": settings.LOCAL_TOKEN}, handle)
    os.chmod(path, 0o600)


@asynccontextmanager
async def lifespan(app: FastAPI):
    import asyncio

    from db.migrate import upgrade
    from db.session import AsyncSessionLocal
    from services import agent as agent_svc
    from services import backup, local_runner
    from services import runners as runner_svc
    from services.organizations import local_org
    from services.users import local_user

    await asyncio.to_thread(upgrade)
    _write_connection()
    if not settings.LOCAL_TOKEN:
        logger.warning("LOCAL_TOKEN is empty: any local process can use this API (development only)")

    async def recover(restarted: bool = False) -> dict | None:
        """Requeue runs whose worker is gone, and let the in-process executor pick them up."""
        async with AsyncSessionLocal() as db:
            # The person and their workspace exist before the first request, so the
            # window's opening burst of calls never races to create them
            user = await local_user(db)
            await local_org(db)
            if restarted:
                from db import cascade
                cleared = await db.run_sync(lambda session: cascade.clear_dangling(session.connection()))
                if cleared:
                    logger.info("cleared %s references to deleted rows", cleared)
            waiting = await runner_svc.recover(db, restarted=restarted)
            await db.commit()
            for project_id in waiting:
                agent_svc.schedule_drain(project_id, user.id)
            return user.preferences

    await local_runner.sync(await recover(restarted=True))

    async def watch() -> None:
        """Every half minute: restart the runner if it died, requeue what it was doing."""
        while True:
            await asyncio.sleep(30)
            try:
                await local_runner.sync(await recover())
            except Exception:
                logger.exception("runner watch failed")

    async def current_preferences() -> dict | None:
        async with AsyncSessionLocal() as db:
            return (await local_user(db)).preferences

    background = [asyncio.create_task(watch()), asyncio.create_task(backup.run_daily(current_preferences))]
    yield
    for task in background:
        task.cancel()
    await local_runner.shutdown()
    (settings.data_dir / "connection.json").unlink(missing_ok=True)
    await engine.dispose()


app = FastAPI(
    title="Gravel API",
    version=VERSION,
    docs_url="/docs" if settings.SHOW_DOCS else None,
    redoc_url="/redoc" if settings.SHOW_DOCS else None,
    lifespan=lifespan,
)

# ── CORS ──────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Request ID + structured logging middleware ────────────────────────────────
@app.middleware("http")
async def request_middleware(request: Request, call_next):
    request_id = str(uuid.uuid4())[:8]
    start = time.perf_counter()
    request.state.request_id = request_id
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000, 1)
    response.headers["X-Request-ID"] = request_id
    logger.info(
        "request method=%s path=%s status=%s duration_ms=%s rid=%s",
        request.method, request.url.path, response.status_code, duration_ms, request_id,
    )
    return response


# ── Global exception handler ──────────────────────────────────────────────────
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled exception rid=%s: %s", getattr(request.state, "request_id", "?"), exc, exc_info=True)
    return JSONResponse(status_code=500, content={"detail": "Internal server error", "code": "INTERNAL_ERROR"})


# ── Health check ──────────────────────────────────────────────────────────────
@app.get("/health", tags=["meta"])
async def health():
    from sqlalchemy import text

    from db.session import AsyncSessionLocal
    db_ok = False
    try:
        async with AsyncSessionLocal() as s:
            await s.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        pass
    return {"status": "ok" if db_ok else "degraded", "db": db_ok}


# ── Routers ───────────────────────────────────────────────────────────────────
API = "/api"
app.include_router(users.router,     prefix=API)
app.include_router(projects.router,  prefix=API)
app.include_router(tasks.router,     prefix=API)
app.include_router(changelog.router, prefix=API)
app.include_router(files.router,     prefix=API)
app.include_router(agent.router,        prefix=API)
app.include_router(integrations.router, prefix=API)
app.include_router(engineers.router,   prefix=API)
app.include_router(task_runs.router,   prefix=API)
app.include_router(board.router,       prefix=API)
app.include_router(artifacts.router,   prefix=API)
app.include_router(workflows.router,   prefix=API)
app.include_router(tags.router,        prefix=API)
app.include_router(prds.router,        prefix=API)
app.include_router(sdlc.router,        prefix=API)
app.include_router(code_graph.router,  prefix=API)
app.include_router(runners.router,     prefix=API)
app.include_router(harnesses.router,   prefix=API)
app.include_router(knowledge_map.router, prefix=API)
app.include_router(links.router,       prefix=API)
app.include_router(backups.router,     prefix=API)
app.include_router(downloads.router,   prefix=API)
app.include_router(updates.router,     prefix=API)
app.include_router(ws.router)  # /ws/{project_id} — no /api prefix

# Uploaded files are not served statically — evidence downloads go through the
# authenticated GET /api/artifacts/{id}/download.
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)

# The web UI, when its static export is present (always in the desktop app). Last, so it
# only answers what no API route did.
import web_static  # noqa: E402

web_static.mount(app)
