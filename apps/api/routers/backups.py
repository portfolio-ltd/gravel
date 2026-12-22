from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from config import settings
from dependencies import CurrentUser
from services import backup

router = APIRouter(prefix="/backups", tags=["backups"])


@router.get("")
async def get_backups(current_user: CurrentUser):
    """Where the data and its backups live, and the backups taken so far."""
    directory = backup.backup_dir(current_user.preferences)
    backups = backup.list_backups(directory)
    return {
        "data_dir": str(settings.data_dir),
        "backup_dir": str(directory),
        "default_backup_dir": str(backup.default_dir()),
        "keep": backup.KEEP,
        "backups": backups,
        "last_backup_at": backups[0]["created_at"] if backups else None,
    }


@router.post("", status_code=201)
async def back_up_now(current_user: CurrentUser):
    import asyncio
    import sqlite3
    try:
        return await asyncio.to_thread(backup.create, backup.backup_dir(current_user.preferences))
    except (OSError, sqlite3.Error) as exc:
        raise HTTPException(400, str(exc))


class DirCheck(BaseModel):
    path: str


@router.post("/check")
async def check_folder(body: DirCheck, current_user: CurrentUser):
    """Can backups go to this folder? Called before the folder is saved as a preference."""
    try:
        path = backup.resolve_dir(body.path) if body.path.strip() else backup.default_dir()
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    problem = backup.check_dir(path)
    if problem:
        raise HTTPException(400, problem)
    return {"path": str(path)}


class Reveal(BaseModel):
    folder: str  # "data" | "backups" — never an arbitrary path


@router.post("/reveal", status_code=204)
async def reveal(body: Reveal, current_user: CurrentUser):
    if body.folder == "data":
        backup.reveal(settings.data_dir)
    elif body.folder == "backups":
        backup.reveal(backup.backup_dir(current_user.preferences))
    else:
        raise HTTPException(400, "folder must be 'data' or 'backups'")
