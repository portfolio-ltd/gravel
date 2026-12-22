"""Backups of the database: one consistent copy a day, the newest KEEP kept.

Copies land in `backups/` inside the data folder unless the person names
another folder (Settings → Your data; stored as the `backupDir` preference) —
a folder that a sync or backup tool already covers is the better place. A
chosen folder has to be inside the home folder, the data folder, or on an
external or network drive (see `resolve_dir`).

A backup is the database only. Uploaded evidence files (`uploads/`) and the
key that encrypts saved API keys (`secret.key`) are not copied, so a backup
restored on another machine asks for API keys again.
"""
import asyncio
import logging
import os
import re
import sqlite3
import string
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from config import settings

logger = logging.getLogger(__name__)

KEEP = 14
EVERY = timedelta(hours=24)
_NAME = re.compile(r"^gravel-(\d{8}-\d{6})\.db$")


def default_dir() -> Path:
    return settings.data_dir / "backups"


def allowed_roots() -> tuple[str, ...]:
    """Folders a backup folder may be inside, each resolved and ending in a separator."""
    roots = [os.path.expanduser("~"), str(settings.data_dir)]
    if sys.platform == "darwin":
        roots.append("/Volumes")
    elif sys.platform.startswith("win"):
        system = os.environ.get("SystemDrive", "C:").upper()
        drives = [f"{letter}:" for letter in string.ascii_uppercase]
        roots += [drive + os.sep for drive in drives if drive != system and os.path.exists(drive + os.sep)]
    else:
        roots += ["/media", "/mnt", "/run/media"]
    return tuple(os.path.join(os.path.realpath(root), "") for root in roots)


def resolve_dir(chosen: str) -> Path:
    """The folder a typed path names, with `~`, `..` and links resolved.

    Raises ValueError with a plain reason when backups may not go there: the
    path comes from a request, so it is only accepted inside the home folder,
    the data folder, or an external or network drive.
    """
    typed = os.path.expanduser(chosen.strip())
    if not os.path.isabs(typed):
        raise ValueError("Use a full path, for example /Users/you/Documents/Gravel backups")
    # Resolved first, then compared: a check on the typed text would let `..` or a link walk out
    resolved = os.path.join(os.path.realpath(typed), "")
    if not resolved.startswith(allowed_roots()):
        raise ValueError("Choose a folder inside your home folder or on an external drive")
    return Path(resolved)


def backup_dir(preferences: dict | None) -> Path:
    """Where backups go: the saved folder, or the default when none is saved or it is not allowed."""
    chosen = str((preferences or {}).get("backupDir") or "").strip()
    if not chosen:
        return default_dir()
    try:
        return resolve_dir(chosen)
    except ValueError as exc:
        logger.warning("saved backup folder is not used (%s); backing up to the default folder", exc)
        return default_dir()


def database_path() -> Path | None:
    """The SQLite file behind DATABASE_URL, or None for another database."""
    prefix = "sqlite+aiosqlite:///"
    return Path(settings.DATABASE_URL[len(prefix):]) if settings.DATABASE_URL.startswith(prefix) else None


def check_dir(path: Path) -> str | None:
    """Why this folder can't hold backups, or None when it can."""
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".gravel-write-test"
        probe.write_text("ok")
        probe.unlink()
    except OSError as exc:
        return f"Gravel can't write to this folder: {exc.strerror or exc}"
    return None


def list_backups(directory: Path) -> list[dict]:
    """Newest first: name, size and when it was taken (UTC)."""
    found = []
    if directory.is_dir():
        for path in directory.iterdir():
            match = _NAME.match(path.name)
            if match and path.is_file():
                taken = datetime.strptime(match.group(1), "%Y%m%d-%H%M%S").replace(tzinfo=timezone.utc)
                found.append({"name": path.name, "size": path.stat().st_size, "created_at": taken})
    return sorted(found, key=lambda b: b["created_at"], reverse=True)


def create(directory: Path, now: datetime | None = None) -> dict:
    """Write one backup and prune old ones. Raises OSError / sqlite3.Error with a plain reason."""
    source = database_path()
    if source is None or not source.exists():
        raise OSError("There is no local database to back up yet")
    problem = check_dir(directory)
    if problem:
        raise OSError(problem)
    now = now or datetime.now(timezone.utc)
    target = directory / f"gravel-{now.strftime('%Y%m%d-%H%M%S')}.db"
    partial = target.with_suffix(".partial")
    # SQLite's online backup gives a consistent copy while the app keeps writing
    src = sqlite3.connect(f"file:{source}?mode=ro", uri=True)
    try:
        dst = sqlite3.connect(partial)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()
    partial.replace(target)
    for old in list_backups(directory)[KEEP:]:
        (directory / old["name"]).unlink(missing_ok=True)
    return {"name": target.name, "size": target.stat().st_size, "created_at": now}


def due(directory: Path, now: datetime | None = None) -> bool:
    backups = list_backups(directory)
    return not backups or (now or datetime.now(timezone.utc)) - backups[0]["created_at"] >= EVERY


async def run_daily(get_preferences) -> None:
    """Background loop: back up once a day while the app is open. Never raises."""
    while True:
        try:
            directory = backup_dir(await get_preferences())
            if due(directory):
                made = await asyncio.to_thread(create, directory)
                logger.info("backup written: %s", directory / made["name"])
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("backup failed: %s", exc)
        await asyncio.sleep(3600)


def reveal(path: Path) -> None:
    """Show a folder in the system file manager."""
    path.mkdir(parents=True, exist_ok=True)
    if sys.platform == "darwin":
        subprocess.Popen(["open", str(path)])
    elif sys.platform.startswith("win"):
        subprocess.Popen(["explorer", str(path)])
    else:
        subprocess.Popen(["xdg-open", str(path)])
