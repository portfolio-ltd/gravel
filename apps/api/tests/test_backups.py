"""Daily database backups and the folder they go to."""
import os
import sqlite3
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from services import backup


@pytest.fixture
def home(tmp_path, monkeypatch):
    """A home folder for the test, so chosen folders can be inside or outside it."""
    folder = tmp_path / "home" / "sam"
    folder.mkdir(parents=True)
    monkeypatch.setenv("HOME", str(folder))
    monkeypatch.setenv("USERPROFILE", str(folder))
    return folder


async def test_backup_now_writes_a_readable_copy(client: AsyncClient, auth_headers: dict, project: dict):
    info = (await client.get("/api/backups", headers=auth_headers)).json()
    assert info["backups"] == [] and info["backup_dir"] == info["default_backup_dir"]
    assert info["backup_dir"].startswith(info["data_dir"])

    made = await client.post("/api/backups", headers=auth_headers)
    assert made.status_code == 201, made.text
    info = (await client.get("/api/backups", headers=auth_headers)).json()
    assert [b["name"] for b in info["backups"]] == [made.json()["name"]] and info["last_backup_at"]

    # The copy is a real database holding the project that existed when it was taken
    copy = sqlite3.connect(f"{info['backup_dir']}/{made.json()['name']}")
    assert copy.execute("select name from projects").fetchall() == [(project["name"],)]
    copy.close()


async def test_backups_follow_the_chosen_folder(client: AsyncClient, auth_headers: dict, home):
    chosen = home / "Documents" / "My backups"
    assert (await client.post("/api/backups/check", json={"path": str(chosen)}, headers=auth_headers)).status_code == 200
    bad = await client.post("/api/backups/check", json={"path": "relative/folder"}, headers=auth_headers)
    assert bad.status_code == 400 and "full path" in bad.json()["detail"]

    await client.put("/api/users/me/preferences", json={"preferences": {"backupDir": str(chosen)}}, headers=auth_headers)
    await client.get("/api/projects", headers=auth_headers)  # make sure the database file exists
    made = await client.post("/api/backups", headers=auth_headers)
    assert made.status_code == 201, made.text
    assert (chosen / made.json()["name"]).is_file()
    assert (await client.post("/api/backups/reveal", json={"folder": "/etc"}, headers=auth_headers)).status_code == 400


async def test_backup_folder_stays_inside_home_or_a_drive(client: AsyncClient, auth_headers: dict, home, tmp_path):
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    (home / "link").symlink_to(outside, target_is_directory=True)
    refused = [
        str(outside / "backups"),                # not under the home folder at all
        str(home / ".." / ".." / "elsewhere"),   # `..` walks out of it
        str(home / "link" / "backups"),          # a link inside it that points out
        str(home) + "-other",                    # only shares the home folder's name as a prefix
    ]
    for path in refused:
        answer = await client.post("/api/backups/check", json={"path": path}, headers=auth_headers)
        assert answer.status_code == 400 and "home folder" in answer.json()["detail"], path
        saved = await client.put("/api/users/me/preferences", json={"preferences": {"backupDir": path}}, headers=auth_headers)
        assert saved.status_code == 400, path
    assert not (outside / "backups").exists() and not (tmp_path / "home" / "sam-other").exists()

    # `~` and `..` that stay inside are fine, and the answer is the resolved folder
    ok = await client.post("/api/backups/check", json={"path": "~/Documents/../Backups"}, headers=auth_headers)
    assert ok.status_code == 200 and ok.json()["path"] == os.path.realpath(home / "Backups")
    # so is the default: an empty path means the folder inside the data folder
    default = await client.post("/api/backups/check", json={"path": " "}, headers=auth_headers)
    assert default.status_code == 200 and default.json()["path"] == str(backup.default_dir())


def test_a_saved_folder_that_is_not_allowed_falls_back_to_the_default(home, tmp_path):
    assert backup.backup_dir({"backupDir": str(tmp_path / "elsewhere")}) == backup.default_dir()
    assert backup.backup_dir({"backupDir": str(home / "Backups")}) == home.resolve() / "Backups"
    assert backup.backup_dir({}) == backup.default_dir() and backup.backup_dir(None) == backup.default_dir()


def test_old_backups_are_pruned_and_daily_is_due(tmp_path):
    now = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
    for day in range(backup.KEEP + 3):
        taken = now - timedelta(days=day)
        (tmp_path / f"gravel-{taken.strftime('%Y%m%d-%H%M%S')}.db").write_bytes(b"x")
    (tmp_path / "notes.txt").write_text("not a backup")
    listed = backup.list_backups(tmp_path)
    assert len(listed) == backup.KEEP + 3 and listed[0]["created_at"] == now
    assert not backup.due(tmp_path, now + timedelta(hours=23))
    assert backup.due(tmp_path, now + timedelta(hours=24))
    assert backup.due(tmp_path / "empty")
