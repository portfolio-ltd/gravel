"""Backups of the database: one consistent copy a day, the newest KEEP kept.

Copies land in `backups/` inside the data folder unless the person names
another folder (Settings → Your data; stored as the `backupDir` preference) —
a folder that a sync or backup tool already covers is the better place.

A backup is the database only. Uploaded evidence files (`uploads/`) and the
key that encrypts saved API keys (`secret.key`) are not copied, so a backup
restored on another machine asks for API keys again.
"""
import asyncio
import logging
import re
import sqlite3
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


def backup_dir(preferences: dict | None) -> Path:
    chosen = str((preferences or {}).get("backupDir") or "").strip()
    return Path(chosen).expanduser() if chosen else default_dir()


def database_path() -> Path | None:
    """The SQLite file behind DATABASE_URL, or None for another database."""
    prefix = "sqlite+aiosqlite:///"
    return Path(settings.DATABASE_URL[len(prefix):]) if settings.DATABASE_URL.startswith(prefix) else None


def check_dir(path: Path) -> str | None:
    """Why this folder can't hold backups, or None when it can."""
    if not path.is_absolute():
        return "Use a full path, for example /Users/you/Documents/Gravel backups"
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
