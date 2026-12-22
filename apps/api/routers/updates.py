"""Is there a newer Gravel, what is in it, and fetching its installer (services/updates.py)."""
from fastapi import APIRouter, HTTPException

from dependencies import CurrentUser
from services import updates
from version import VERSION

router = APIRouter(prefix="/updates", tags=["updates"])


def _current(reported: str | None) -> str:
    """The running app's version: what the desktop shell reports, else this code's own."""
    parsed = updates.parse_version(reported)
    return ".".join(str(part) for part in parsed) if parsed else VERSION


@router.get("")
async def check(current_user: CurrentUser, current: str | None = None, refresh: bool = False):
    """The newest release and whether it is newer than the running app. `error` says why when GitHub can't be asked."""
    running = _current(current)
    release, error = None, None
    try:
        release = await updates.latest(refresh)
    except updates.UpdateError as exc:
        error = str(exc)
    return {
        "current": running,
        "latest": release,
        "update_available": bool(release and updates.is_newer(release["version"], running)),
        "error": error,
        "download": updates.download_state(),
    }


@router.get("/notes")
async def notes(current_user: CurrentUser, version: str | None = None):
    """Release notes for one version (the running one by default); `notes` is null when it has no release."""
    wanted = _current(version)
    try:
        release = await updates.release_for(wanted)
    except updates.UpdateError as exc:
        raise HTTPException(502, str(exc))
    return {"version": wanted, "name": release["name"] if release else None,
            "notes": (release["notes"] or None) if release else None, "url": release["url"] if release else None}


@router.post("/download", status_code=202)
async def download(current_user: CurrentUser):
    """Fetch the newest release's installer into the Downloads folder. Poll GET /updates for progress."""
    try:
        release = await updates.latest()
        if not release:
            raise updates.UpdateError("There is no release to download")
        return updates.start_download(release)
    except updates.UpdateError as exc:
        raise HTTPException(400, str(exc))


@router.post("/open")
async def open_installer(current_user: CurrentUser):
    try:
        return {"path": updates.open_installer()}
    except updates.UpdateError as exc:
        raise HTTPException(400, str(exc))
