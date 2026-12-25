"""Exports saved into the Downloads folder (the desktop window cannot download)."""
import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from dependencies import DB, CurrentOrg, CurrentUser
from services import downloads

router = APIRouter(prefix="/downloads", tags=["downloads"])


class Saved(BaseModel):
    name: str
    path: str


class Reveal(BaseModel):
    name: str


def _save(name: str, data: bytes) -> Saved:
    try:
        path = downloads.save(name, data)
    except (ValueError, OSError) as exc:
        raise HTTPException(400, f"Could not save into the Downloads folder: {exc}")
    return Saved(name=path.name, path=str(path))


@router.post("/knowledge", response_model=Saved)
async def save_knowledge(current_user: CurrentUser, org: CurrentOrg, db: DB, project_id: str | None = None):
    """Accepted knowledge as KNOWLEDGE.md in the Downloads folder."""
    from routers.sdlc import export_knowledge
    response = await export_knowledge(current_user, org, db, project_id)
    return _save("KNOWLEDGE.md", bytes(response.body))


@router.post("/vault", response_model=Saved)
async def save_vault(current_user: CurrentUser, org: CurrentOrg, db: DB, project_id: str | None = None):
    """The Obsidian vault export as a zip in the Downloads folder."""
    from routers.knowledge_map import export_obsidian
    response = await export_obsidian(current_user, org, db, project_id)
    named = re.search(r'filename="([^"]+)"', response.headers.get("content-disposition", ""))
    return _save(named.group(1) if named else "gravel-vault.zip", bytes(response.body))


@router.post("/reveal", status_code=204)
async def reveal(body: Reveal, current_user: CurrentUser):
    """Show a file saved here in the file manager."""
    try:
        downloads.reveal(body.name)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except FileNotFoundError:
        raise HTTPException(404, "That file is no longer in the Downloads folder")
