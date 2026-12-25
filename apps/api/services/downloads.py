"""Files the person asks to keep: saved into their Downloads folder.

The desktop window cannot take a browser-style download (the webview cancels
them), so exports are written here by the app and shown in the file manager.
"""
import os
import re
import subprocess
import sys
from pathlib import Path

from services.updates import downloads_dir

_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._()-]{0,119}")
# Opened with the computer's default app; anything else is only shown in its folder
SAFE_TO_OPEN = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".txt", ".log", ".json", ".md", ".csv", ".xml", ".pdf"}


def _target(name: str) -> str:
    """A file name inside the Downloads folder and nowhere else."""
    if not _NAME.fullmatch(name) or name.endswith("."):
        raise ValueError("That file name is not accepted")
    root = os.path.join(os.path.realpath(str(downloads_dir())), "")
    target = os.path.realpath(os.path.join(root, name))
    if not target.startswith(root):
        raise ValueError("That file name is not accepted")
    return target


def save(name: str, data: bytes) -> Path:
    """Write `data` as `name`; an existing file is kept and the new one gets " (2)", " (3)" …"""
    downloads_dir().mkdir(parents=True, exist_ok=True)
    stem, suffix = os.path.splitext(name)
    for attempt in range(1, 1000):
        candidate = name if attempt == 1 else f"{stem} ({attempt}){suffix}"
        target = _target(candidate)
        try:
            with open(target, "xb") as handle:
                handle.write(data)
            return Path(target)
        except FileExistsError:
            continue
    raise ValueError("Too many files with that name in Downloads")


def show(path: str | Path) -> None:
    """Select the file in the system file manager."""
    path = str(path)
    if sys.platform == "darwin":
        subprocess.Popen(["open", "-R", path])
    elif sys.platform.startswith("win"):
        subprocess.Popen(["explorer", "/select,", path])
    else:
        subprocess.Popen(["xdg-open", os.path.dirname(path)])


def reveal(name: str) -> None:
    target = _target(name)
    if not os.path.isfile(target):
        raise FileNotFoundError(name)
    show(target)


def open_file(path: Path) -> str:
    """Open a stored file with the computer's default app. Returns "opened" or, for a
    type that could run something, "shown" (selected in its folder instead)."""
    if path.suffix.lower() not in SAFE_TO_OPEN:
        show(path)
        return "shown"
    if sys.platform == "darwin":
        subprocess.Popen(["open", str(path)])
    elif sys.platform.startswith("win"):
        os.startfile(str(path))  # noqa: S606 (a stored file of a listed type)
    else:
        subprocess.Popen(["xdg-open", str(path)])
    return "opened"
