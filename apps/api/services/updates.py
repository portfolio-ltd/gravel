"""Update check: is there a newer Gravel than the one running, and what is in it.

The only thing asked is GitHub's public release list for the Gravel repository.
Nothing about this computer or its data is sent. The check is turned off with
the "Check for updates" setting: the UI then never calls these endpoints.

"Upgrade" downloads the installer for this computer into the Downloads folder
and checks it against the size and SHA-256 GitHub publishes for it. Installing
is left to the person (open the installer, replace the app): the data folder
is separate from the app, so everything stays.
"""
import asyncio
import hashlib
import logging
import os
import platform
import re
import subprocess
import sys
import time
from pathlib import Path

import httpx

logger = logging.getLogger(__name__)

REPO = "portfolio-ltd/gravel"
RELEASES_API = f"https://api.github.com/repos/{REPO}/releases"
DOWNLOAD_PREFIX = f"https://github.com/{REPO}/releases/download/"
CACHE_SECONDS = 6 * 3600
ERROR_CACHE_SECONDS = 600
MAX_INSTALLER_BYTES = 600 * 1024 * 1024

# Bounded on purpose: versions arrive in a query string
_VERSION = re.compile(r"v?(\d{1,5})\.(\d{1,5})\.(\d{1,5})")
UNREACHABLE = "GitHub could not be reached. Check your connection and try again."
LIMITED = "GitHub is limiting requests from this network right now. Try again in a while."
UNWELL = "GitHub did not answer the way it should. Try again later."
_ASSET_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,150}")

# Tests swap in an httpx.MockTransport here, so no test reaches GitHub
_transport: httpx.AsyncBaseTransport | None = None
# path → (when, value, error): one answer per release question for a few hours
_cache: dict[str, tuple[float, dict | None, str | None]] = {}
_download: dict = {"state": "idle"}
_download_task: asyncio.Task | None = None


class UpdateError(RuntimeError):
    """The installer cannot be downloaded or opened; the message is written for the person."""


def parse_version(text: str | None) -> tuple[int, int, int] | None:
    """(0, 3, 0) for "0.3.0" or "v0.3.0"; None for anything else, pre-releases included."""
    text = (text or "").strip()
    match = _VERSION.fullmatch(text) if len(text) <= 20 else None
    return (int(match[1]), int(match[2]), int(match[3])) if match else None


def is_newer(candidate: str | None, current: str | None) -> bool:
    new, now = parse_version(candidate), parse_version(current)
    return bool(new and now and new > now)


def installer_suffixes() -> tuple[str, ...]:
    """How the installer for this computer ends, most preferred first."""
    arm = platform.machine().lower() in ("arm64", "aarch64")
    if sys.platform == "darwin":
        return ("_aarch64.dmg",) if arm else ("_x64.dmg", "_x86_64.dmg")
    if sys.platform.startswith("win"):
        return ("-setup.exe", ".msi")
    return (".AppImage", ".deb")


def pick_installer(assets: list | None, suffixes: tuple[str, ...] | None = None) -> dict | None:
    """The release file to download on this computer, or None when the release has none for it."""
    for suffix in suffixes or installer_suffixes():
        for asset in assets or []:
            if not isinstance(asset, dict):
                continue
            name, url = str(asset.get("name") or ""), str(asset.get("browser_download_url") or "")
            if name.endswith(suffix) and _ASSET_NAME.fullmatch(name) and url.startswith(DOWNLOAD_PREFIX):
                digest = str(asset.get("digest") or "")
                return {
                    "name": name, "url": url, "size": int(asset.get("size") or 0),
                    "sha256": digest.removeprefix("sha256:") if digest.startswith("sha256:") else None,
                }
    return None


def _release(data: dict) -> dict | None:
    version = parse_version(data.get("tag_name"))
    if version is None or data.get("draft") or data.get("prerelease"):
        return None
    return {
        "version": ".".join(str(part) for part in version),
        "name": str(data.get("name") or data.get("tag_name") or ""),
        "notes": str(data.get("body") or "").strip(),
        "url": str(data.get("html_url") or f"https://github.com/{REPO}/releases"),
        "published_at": data.get("published_at"),
        "installer": pick_installer(data.get("assets")),
    }


def _client(timeout: float) -> httpx.AsyncClient:
    return httpx.AsyncClient(
        timeout=timeout, follow_redirects=True, transport=_transport,
        headers={"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "Gravel"},
    )


async def _ask(path: str, refresh: bool = False) -> tuple[dict | None, str | None]:
    """(release, error) for one release address. The release is None when there is none there;
    the error says why GitHub could not be asked (offline, rate limit, GitHub down)."""
    cached = _cache.get(path)
    if cached and not refresh:
        when, value, error = cached
        if time.monotonic() - when < (ERROR_CACHE_SECONDS if error else CACHE_SECONDS):
            return value, error
    value, error = None, None
    try:
        async with _client(8) as client:
            resp = await client.get(f"{RELEASES_API}/{path}")
    except httpx.HTTPError as exc:
        logger.info("Update check: GitHub could not be reached (%s)", type(exc).__name__)
        error = UNREACHABLE
    else:
        if resp.status_code == 200:
            try:
                body = resp.json()
                value = _release(body) if isinstance(body, dict) else None
            except ValueError:
                error = UNWELL
        elif resp.status_code in (403, 429):
            error = LIMITED
        elif resp.status_code != 404:
            logger.info("Update check: GitHub answered %s", resp.status_code)
            error = UNWELL
    _cache[path] = (time.monotonic(), value, error)
    return value, error


async def latest(refresh: bool = False) -> tuple[dict | None, str | None]:
    """(the newest published release, never a draft or pre-release; why it could not be asked)."""
    return await _ask("latest", refresh)


async def release_for(version: str) -> tuple[dict | None, str | None]:
    """(the release with this version's tag, for "What's new" after an update; why it could not be asked)."""
    parsed = parse_version(version)
    if parsed is None:
        return None, None
    return await _ask("tags/v" + ".".join(str(part) for part in parsed))


# ── Downloading the installer ─────────────────────────────────────────────────

def downloads_dir() -> Path:
    return Path(os.path.expanduser("~")) / "Downloads"


def download_state() -> dict:
    return dict(_download)


def _target(name: str) -> str:
    """Where an installer is saved: its own name, inside the Downloads folder and nowhere else."""
    if not _ASSET_NAME.fullmatch(name):
        raise UpdateError("The release names its installer in a way Gravel does not accept")
    root = os.path.join(os.path.realpath(str(downloads_dir())), "")
    target = os.path.realpath(os.path.join(root, name))
    if not target.startswith(root):
        raise UpdateError("The release names its installer in a way Gravel does not accept")
    return target


def _sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


async def _fetch(installer: dict, version: str) -> None:
    name, url, size, sha256 = installer["name"], installer["url"], installer.get("size") or 0, installer.get("sha256")
    _download.clear()
    _download.update({"state": "downloading", "version": version, "name": name, "received": 0, "total": size})
    part = None
    try:
        if not url.startswith(DOWNLOAD_PREFIX):
            raise UpdateError("The installer is not on Gravel's release page")
        if size > MAX_INSTALLER_BYTES:
            raise UpdateError("The installer is larger than Gravel expects")
        target = _target(name)
        part = target + ".part"
        os.makedirs(os.path.dirname(target), exist_ok=True)
        # Already here from an earlier try, and it is the file GitHub describes: nothing to fetch
        if sha256 and os.path.isfile(target) and await asyncio.to_thread(_sha256, target) == sha256:
            _download.update({"state": "ready", "path": target, "received": size})
            return
        digest = hashlib.sha256()
        received = 0
        async with _client(60) as client, client.stream("GET", url) as resp:
            if resp.status_code != 200:
                raise UpdateError(f"The download answered {resp.status_code}")
            with open(part, "wb") as handle:
                async for chunk in resp.aiter_bytes(256 * 1024):
                    received += len(chunk)
                    if received > MAX_INSTALLER_BYTES:
                        raise UpdateError("The installer is larger than Gravel expects")
                    handle.write(chunk)
                    digest.update(chunk)
                    _download["received"] = received
        if size and received != size:
            raise UpdateError("The download was cut short. Try again.")
        if sha256 and digest.hexdigest() != sha256:
            raise UpdateError("The downloaded file does not match the one GitHub published, so it was thrown away")
        os.replace(part, target)
        part = None
        _download.update({"state": "ready", "path": target})
    except (UpdateError, httpx.HTTPError, OSError) as exc:
        logger.warning("Update download failed: %s", exc)
        message = str(exc) if isinstance(exc, (UpdateError, OSError)) else "The download was interrupted. Try again."
        _download.update({"state": "failed", "error": message})
    finally:
        if part and os.path.exists(part):
            try:
                os.remove(part)
            except OSError:
                pass


def start_download(release: dict) -> dict:
    """Begin fetching the release's installer in the background; the state says how far it is."""
    global _download_task
    installer = release.get("installer")
    if not installer:
        raise UpdateError("This release has no installer for this computer. Open the release page instead.")
    if _download.get("state") == "downloading" and _download_task and not _download_task.done():
        return download_state()
    _download.clear()
    _download.update({"state": "downloading", "version": release["version"], "name": installer["name"],
                      "received": 0, "total": installer.get("size") or 0})
    _download_task = asyncio.get_running_loop().create_task(_fetch(installer, release["version"]))
    return download_state()


def open_installer() -> str:
    """Open the downloaded installer (on macOS: mount the disk image and show it)."""
    path = _download.get("path") if _download.get("state") == "ready" else None
    if not path or not os.path.isfile(path):
        raise UpdateError("The installer is not downloaded yet")
    if sys.platform == "darwin":
        subprocess.Popen(["open", path])
    elif sys.platform.startswith("win"):
        subprocess.Popen(["explorer", "/select,", path])
    else:
        subprocess.Popen(["xdg-open", os.path.dirname(path)])
    return path
