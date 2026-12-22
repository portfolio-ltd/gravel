"""Update check: version comparison, the release picked for this computer, the installer download."""
import asyncio
import hashlib
import json
from pathlib import Path

import httpx
import pytest
from httpx import AsyncClient

from services import updates
from version import VERSION

INSTALLER = b"gravel installer bytes " * 4000
SHA = hashlib.sha256(INSTALLER).hexdigest()
DMG_URL = "https://github.com/portfolio-ltd/gravel/releases/download/v9.1.0/Gravel_9.1.0_aarch64.dmg"


def _release(tag: str = "v9.1.0", **extra) -> dict:
    return {
        "tag_name": tag, "name": f"Gravel {tag[1:]}", "body": "## Added\n\n- Something new",
        "html_url": f"https://github.com/portfolio-ltd/gravel/releases/tag/{tag}",
        "published_at": "2027-01-05T10:00:00Z", "draft": False, "prerelease": False,
        "assets": [
            {"name": "Gravel_9.1.0_x64.dmg", "size": 10, "browser_download_url": DMG_URL.replace("aarch64", "x64")},
            {"name": "Gravel_9.1.0_aarch64.dmg", "size": len(INSTALLER), "digest": f"sha256:{SHA}",
             "browser_download_url": DMG_URL},
        ],
        **extra,
    }


@pytest.fixture
def github(monkeypatch, tmp_path):
    """A stand-in for GitHub: `github.release` is what the release list answers, `github.calls` what was asked.
    The home folder is the test's own, so downloads land in a scratch Downloads folder."""
    class Fake:
        release: dict | None = _release()
        status = 200
        body = INSTALLER
        calls: list[str] = []

    fake = Fake()
    fake.calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        fake.calls.append(str(request.url))
        if request.url.host == "api.github.com":
            if fake.status != 200:
                return httpx.Response(fake.status, json={"message": "no"})
            if fake.release is None:
                return httpx.Response(404, json={"message": "Not Found"})
            return httpx.Response(200, json=fake.release)
        return httpx.Response(200, content=fake.body)

    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    monkeypatch.setattr(updates, "_transport", httpx.MockTransport(handler))
    monkeypatch.setattr(updates, "installer_suffixes", lambda: ("_aarch64.dmg",))
    updates._cache.clear()
    updates._download.clear()
    updates._download.update({"state": "idle"})
    yield fake
    updates._cache.clear()


def test_versions_compare_as_numbers():
    assert updates.parse_version("v0.3.0") == (0, 3, 0) and updates.parse_version(" 1.10.2 ") == (1, 10, 2)
    assert updates.parse_version("0.3") is None and updates.parse_version("0.3.0-beta.1") is None
    assert updates.is_newer("0.10.0", "0.9.9") and updates.is_newer("v1.0.0", "0.99.99")
    assert not updates.is_newer("0.3.0", "0.3.0") and not updates.is_newer("0.2.9", "0.3.0")
    # Something that is not a version never counts as an update
    assert not updates.is_newer("nightly", "0.3.0") and not updates.is_newer("0.4.0", None)


def test_the_code_and_the_desktop_shell_agree_on_the_version():
    conf = Path(__file__).resolve().parents[2] / "desktop" / "src-tauri" / "tauri.conf.json"
    if conf.exists():
        assert json.loads(conf.read_text())["version"] == VERSION


def test_installer_is_picked_for_this_computer():
    assets = _release()["assets"]
    assert updates.pick_installer(assets, ("_aarch64.dmg",)) == {
        "name": "Gravel_9.1.0_aarch64.dmg", "url": DMG_URL, "size": len(INSTALLER), "sha256": SHA}
    assert updates.pick_installer(assets, ("_x64.dmg",))["sha256"] is None  # an older release without digests
    assert updates.pick_installer(assets, (".msi",)) is None
    # A file from anywhere but Gravel's own release page, or with a path in its name, is not an installer
    elsewhere = [{"name": "Gravel_9.1.0_aarch64.dmg", "browser_download_url": "https://example.com/Gravel_9.1.0_aarch64.dmg"}]
    sneaky = [{"name": "../Gravel_9.1.0_aarch64.dmg", "browser_download_url": DMG_URL}]
    assert updates.pick_installer(elsewhere, ("_aarch64.dmg",)) is None
    assert updates.pick_installer(sneaky, ("_aarch64.dmg",)) is None


async def test_check_reports_a_newer_release(client: AsyncClient, auth_headers: dict, github):
    body = (await client.get("/api/updates?current=0.3.0", headers=auth_headers)).json()
    assert body["current"] == "0.3.0" and body["update_available"] is True and body["error"] is None
    assert body["latest"]["version"] == "9.1.0" and body["latest"]["notes"].startswith("## Added")
    assert body["latest"]["installer"]["name"] == "Gravel_9.1.0_aarch64.dmg"
    assert body["download"] == {"state": "idle"}

    # Answered from memory the second time; `refresh` asks GitHub again
    await client.get("/api/updates?current=0.3.0", headers=auth_headers)
    assert len(github.calls) == 1
    await client.get("/api/updates?current=0.3.0&refresh=true", headers=auth_headers)
    assert len(github.calls) == 2

    # Already on it, or ahead of it: nothing to offer. Without a version from the shell, the code's own is used
    assert (await client.get("/api/updates?current=9.1.0", headers=auth_headers)).json()["update_available"] is False
    assert (await client.get("/api/updates?current=10.0.0", headers=auth_headers)).json()["update_available"] is False
    assert (await client.get("/api/updates", headers=auth_headers)).json()["current"] == VERSION

    assert (await client.get("/api/updates")).status_code == 401


async def test_check_says_why_when_github_cannot_be_asked(client: AsyncClient, auth_headers: dict, github):
    github.status = 403
    body = (await client.get("/api/updates?current=0.3.0", headers=auth_headers)).json()
    assert body["update_available"] is False and body["latest"] is None and "limiting" in body["error"]

    # Drafts, pre-releases and a repository without releases are simply "nothing newer"
    github.status = 200
    for release in (None, _release(prerelease=True), _release(draft=True), _release(tag="nightly")):
        github.release = release
        body = (await client.get("/api/updates?current=0.3.0&refresh=true", headers=auth_headers)).json()
        assert body["update_available"] is False and body["latest"] is None and body["error"] is None


async def test_notes_for_the_running_version(client: AsyncClient, auth_headers: dict, github):
    github.release = _release(tag="v0.3.0")
    body = (await client.get("/api/updates/notes?version=0.3.0", headers=auth_headers)).json()
    assert body["version"] == "0.3.0" and body["notes"].startswith("## Added") and body["url"].endswith("v0.3.0")
    assert github.calls[-1].endswith("/releases/tags/v0.3.0")

    github.release = None  # a build that was never released: no notes, not an error
    body = (await client.get("/api/updates/notes?version=0.3.1", headers=auth_headers)).json()
    assert body == {"version": "0.3.1", "name": None, "notes": None, "url": None}

    github.status = 500
    assert (await client.get("/api/updates/notes?version=0.3.2", headers=auth_headers)).status_code == 502


async def _finished(client: AsyncClient, headers: dict) -> dict:
    for _ in range(100):
        state = (await client.get("/api/updates?current=0.3.0", headers=headers)).json()["download"]
        if state["state"] != "downloading":
            return state
        await asyncio.sleep(0.05)
    raise AssertionError("download never finished")


async def test_upgrade_downloads_and_checks_the_installer(client: AsyncClient, auth_headers: dict, github, monkeypatch):
    assert (await client.post("/api/updates/open", headers=auth_headers)).status_code == 400  # nothing downloaded yet

    started = await client.post("/api/updates/download", headers=auth_headers)
    assert started.status_code == 202, started.text
    assert started.json()["state"] == "downloading" and started.json()["total"] == len(INSTALLER)
    state = await _finished(client, auth_headers)
    assert state["state"] == "ready", state
    saved = Path(state["path"])
    assert saved == (updates.downloads_dir() / "Gravel_9.1.0_aarch64.dmg").resolve()
    assert saved.read_bytes() == INSTALLER and not saved.with_name(saved.name + ".part").exists()

    opened: list[list[str]] = []
    monkeypatch.setattr(updates.subprocess, "Popen", lambda args: opened.append(args))
    assert (await client.post("/api/updates/open", headers=auth_headers)).json()["path"] == str(saved)
    assert opened and opened[0][-1] in (str(saved), str(saved.parent))

    # A file that is not the one GitHub published is thrown away
    saved.unlink()
    github.body = INSTALLER[:-1] + b"!"
    await client.post("/api/updates/download", headers=auth_headers)
    state = await _finished(client, auth_headers)
    assert state["state"] == "failed" and "does not match" in state["error"]
    assert not saved.exists() and not saved.with_name(saved.name + ".part").exists()

    # So is one that stops early
    github.body = INSTALLER[:100]
    await client.post("/api/updates/download", headers=auth_headers)
    state = await _finished(client, auth_headers)
    assert state["state"] == "failed" and "cut short" in state["error"]


async def test_upgrade_needs_an_installer_for_this_computer(client: AsyncClient, auth_headers: dict, github, monkeypatch):
    monkeypatch.setattr(updates, "installer_suffixes", lambda: (".msi",))
    resp = await client.post("/api/updates/download", headers=auth_headers)
    assert resp.status_code == 400 and "release page" in resp.json()["detail"]
