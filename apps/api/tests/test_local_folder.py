"""A project whose code is a folder on this computer: the folder check, the project, the code map."""
import os
import subprocess

import pytest
from httpx import AsyncClient

from services import code_graph, local_repo
from tests.test_graph_engineering import _wait


@pytest.fixture
def home(tmp_path, monkeypatch):
    """A home folder for the test, so chosen folders can be inside or outside it."""
    folder = tmp_path / "home" / "sam"
    folder.mkdir(parents=True)
    monkeypatch.setenv("HOME", str(folder))
    monkeypatch.setenv("USERPROFILE", str(folder))
    return folder


def _git(folder, *args: str) -> None:
    subprocess.run(["git", "-C", str(folder), "-c", "user.name=Sam", "-c", "user.email=sam@example.com", *args],
                   check=True, capture_output=True)


@pytest.fixture
def repo(home):
    """~/code/shop: a small repository on the branch `trunk` with one commit."""
    folder = home / "code" / "shop"
    (folder / "api").mkdir(parents=True)
    (folder / "node_modules" / "left-pad").mkdir(parents=True)
    (folder / "README.md").write_text("# Shop\n\nOrders and billing.\n")
    (folder / "api" / "orders.py").write_text("from api import billing\n\n\ndef place():\n    return billing.charge()\n")
    (folder / "api" / "billing.py").write_text("def charge():\n    return True\n")
    (folder / "api" / "__init__.py").write_text("")
    (folder / "requirements.txt").write_text("fastapi\npytest\n")
    (folder / ".gitignore").write_text("node_modules/\n.env\n")
    (folder / ".env").write_text("SECRET=not-for-the-map\n")
    (folder / "node_modules" / "left-pad" / "index.js").write_text("module.exports = 1\n")
    _git(folder, "init", "-q")
    _git(folder, "checkout", "-q", "-b", "trunk")
    _git(folder, "add", "-A")
    _git(folder, "commit", "-q", "-m", "First commit")
    return folder


def test_is_local_tells_folders_from_github_addresses():
    assert local_repo.is_local("/Users/sam/code/shop")
    assert local_repo.is_local("~/code/shop")
    assert local_repo.is_local("C:\\code\\shop")
    assert not local_repo.is_local("acme/shop")
    assert not local_repo.is_local("https://github.com/acme/shop")
    assert not local_repo.is_local(None)


async def test_check_folder(client: AsyncClient, auth_headers: dict, home, repo, tmp_path):
    async def check(path: str):
        return await client.post("/api/projects/check-folder", json={"path": path}, headers=auth_headers)

    found = await check(str(repo))
    assert found.status_code == 200, found.text
    body = found.json()
    assert body["path"] == os.path.realpath(repo) and body["name"] == "shop"
    assert body["branch"] == "trunk" and len(body["commit"]) == 40
    assert body["files"] == 6  # what Git tracks: .env and node_modules are ignored
    assert body["uncommitted"] == 0 and body["github_repo"] is None

    # `~` is the home folder; a GitHub remote and unsaved work are reported
    _git(repo, "remote", "add", "origin", "git@github.com:acme/shop.git")
    (repo / "api" / "billing.py").write_text("def charge():\n    return False\n")
    body = (await check("~/code/shop/")).json()
    assert body["path"] == os.path.realpath(repo)
    assert body["github_repo"] == "acme/shop" and body["uncommitted"] == 1

    # Reasons a folder cannot be a project
    for path, reason in [
        ("code/shop", "full path"),
        (str(tmp_path / "elsewhere"), "home folder"),
        (str(home / "code" / "missing"), "does not exist"),
        (str(home / "code"), "not a Git repository"),
        (str(repo / "api"), "top folder"),
    ]:
        refused = await check(path)
        assert refused.status_code == 400, (path, refused.text)
        assert reason in refused.json()["detail"], (path, refused.json())

    empty = home / "code" / "empty"
    empty.mkdir()
    _git(empty, "init", "-q")
    refused = await check(str(empty))
    assert refused.status_code == 400 and "no commits" in refused.json()["detail"]


async def test_project_from_a_folder(client: AsyncClient, auth_headers: dict, home, repo):
    resp = await client.post("/api/projects", json={"name": "Shop", "repo_url": "~/code/shop"}, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    project = resp.json()
    # Stored resolved, on the branch the folder is on
    assert project["repo_url"] == os.path.realpath(repo)
    assert project["default_branch"] == "trunk"

    # A branch that was asked for is kept
    resp = await client.post("/api/projects", json={"name": "Shop 2", "repo_url": str(repo), "default_branch": "release"},
                             headers=auth_headers)
    assert resp.json()["default_branch"] == "release"

    # A folder that is not a repository is refused with the reason, on create and on change
    resp = await client.post("/api/projects", json={"name": "Nope", "repo_url": str(home / "code")}, headers=auth_headers)
    assert resp.status_code == 400 and "not a Git repository" in resp.json()["detail"]
    resp = await client.patch(f"/api/projects/{project['id']}", json={"repo_url": str(home / "code")}, headers=auth_headers)
    assert resp.status_code == 400

    # GitHub addresses are kept as they were
    resp = await client.patch(f"/api/projects/{project['id']}", json={"repo_url": "https://github.com/acme/shop"},
                              headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["repo_url"] == "https://github.com/acme/shop"


def test_read_folder_takes_tracked_files_only(home, repo):
    # A tracked link that points out of the folder is listed but never read
    outside = home / "secrets.py"
    outside.write_text("TOKEN = 'outside the project'\n")
    os.symlink(outside, repo / "api" / "linked.py")
    _git(repo, "add", "-A")
    _git(repo, "commit", "-q", "-m", "Add a link")

    snapshot = code_graph.read_folder(local_repo.resolve_folder(str(repo)))
    assert len(snapshot.commit_sha or "") == 40
    assert "api/orders.py" in snapshot.files and "README.md" in snapshot.files and "requirements.txt" in snapshot.files
    assert "api/linked.py" in snapshot.paths and "api/linked.py" not in snapshot.files
    assert not any(path.startswith("node_modules/") or path == ".env" for path in snapshot.paths)
    assert "outside the project" not in "".join(snapshot.files.values())


async def test_code_map_of_a_folder(client: AsyncClient, auth_headers: dict, home, repo):
    project = (await client.post("/api/projects", json={"name": "Shop", "repo_url": str(repo)}, headers=auth_headers)).json()
    pid = project["id"]
    resp = await client.post(f"/api/projects/{pid}/code-graph/build", headers=auth_headers)
    assert resp.status_code == 202, resp.text

    async def ready():
        body = (await client.get(f"/api/projects/{pid}/code-graph", headers=auth_headers)).json()
        return body if body and body["status"] in ("ready", "failed") else None
    graph = await _wait(ready)
    assert graph["status"] == "ready", graph
    assert len(graph["commit_sha"]) == 40 and graph["graph"]["modules"]
    assert "Python" in graph["graph"]["stack"] or graph["graph"]["stats"]
