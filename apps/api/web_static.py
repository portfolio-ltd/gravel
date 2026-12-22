"""Serve the web UI (apps/web's static export) from the API, so the desktop
window talks to one local address and needs no second process."""
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

from config import settings

RESERVED = ("api/", "ws/", "uploads/", "health", "docs", "redoc", "openapi.json")


def web_dir() -> Path | None:
    candidate = Path(settings.WEB_DIR) if settings.WEB_DIR else Path(__file__).resolve().parent.parent / "web" / "out"
    return candidate if (candidate / "index.html").is_file() else None


def resolve(root: Path, path: str) -> Path | None:
    """The file for a URL path: the file itself, `<path>.html`, or `<path>/index.html`; never outside root."""
    clean = path.strip("/")
    for candidate in (root / clean, root / f"{clean}.html", root / clean / "index.html") if clean else (root / "index.html",):
        try:
            resolved = candidate.resolve()
        except OSError:
            continue
        if resolved.is_file() and root.resolve() in resolved.parents:
            return resolved
    return None


def mount(app: FastAPI) -> bool:
    """Register the catch-all UI route. Call after every API router is included."""
    root = web_dir()
    if root is None:
        return False

    @app.get("/{path:path}", include_in_schema=False)
    async def ui(path: str):
        if path.startswith(RESERVED):
            raise HTTPException(status_code=404, detail="Not found")
        found = resolve(root, path)
        if found is None:
            missing = root / "404.html"
            if missing.is_file():
                return FileResponse(missing, status_code=404)
            raise HTTPException(status_code=404, detail="Not found")
        # Hashed assets never change; pages must be re-read after an app update
        immutable = "/_next/static/" in found.as_posix()
        return FileResponse(found, headers={"Cache-Control": "public, max-age=31536000, immutable" if immutable else "no-cache"})

    return True
