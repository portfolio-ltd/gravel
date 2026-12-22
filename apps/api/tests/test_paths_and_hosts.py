"""Uploaded files stay inside the upload folder, and only github.com counts as GitHub."""
import io
from pathlib import Path

import pytest
from fastapi import HTTPException, UploadFile
from httpx import AsyncClient
from starlette.datastructures import Headers

from config import settings
from services import storage
from services.github import normalize_repo


@pytest.mark.parametrize("value", [
    "acme/shop",
    "  acme/shop  ",
    "https://github.com/acme/shop",
    "https://github.com/acme/shop.git",
    "http://www.github.com/acme/shop/",
    "https://GitHub.com/acme/shop/tree/main?tab=readme#top",
    "github.com/acme/shop",
    "git@github.com:acme/shop.git",
    "ssh://git@github.com/acme/shop.git",
])
def test_github_repositories_are_recognised(value):
    assert normalize_repo(value) == "acme/shop"


@pytest.mark.parametrize("value", [
    "https://evil.example/github.com/acme/shop",   # github.com only appears in the path
    "https://github.com.evil.example/acme/shop",   # ... or as the start of another host
    "https://evilgithub.com/acme/shop",
    "https://gitlab.com/acme/shop",
    "gitlab.com/acme/shop",
    "git@gitlab.com:acme/shop.git",
    "acme",
    "",
])
def test_other_hosts_are_not_github(value):
    with pytest.raises(ValueError):
        normalize_repo(value)


def _upload(filename: str, body: bytes = b"hello") -> UploadFile:
    return UploadFile(io.BytesIO(body), filename=filename, headers=Headers({"content-type": "text/plain"}))


async def test_uploads_land_inside_the_upload_folder_whatever_they_are_called():
    root = Path(settings.UPLOAD_DIR).resolve()
    saved = await storage.save_upload(_upload("../../../outside.txt"), "../../elsewhere", storage.ALLOWED_PRD_TYPES)
    path = Path(saved["file_path"])
    assert root in path.parents and path.read_bytes() == b"hello" and saved["filename"] == "outside.txt"

    rel, name = await storage.save_artifact(_upload("..\\..\\report.log"), "../../run")
    assert name.endswith("report.log") and root in storage.resolve_stored(rel).parents
    assert storage.resolve_stored(rel).read_bytes() == b"hello"


def test_stored_paths_outside_the_upload_folder_are_refused(tmp_path):
    root = Path(settings.UPLOAD_DIR).resolve()
    (root / "kept").mkdir(exist_ok=True)
    (root / "kept" / "a.txt").write_text("a")
    assert storage.resolve_stored("kept/a.txt") == root / "kept" / "a.txt"
    assert storage.resolve_stored(str(root / "kept" / "a.txt")) == root / "kept" / "a.txt"

    outside = tmp_path / "secret.txt"
    outside.write_text("secret")
    link = root / "kept" / "link.txt"
    if not link.is_symlink():
        link.symlink_to(outside)
    sibling = Path(str(root) + "-other")   # shares the folder's name as a prefix
    for path in ["../secret.txt", "kept/../../secret.txt", str(outside), "kept/link.txt", str(sibling / "a.txt"), ""]:
        with pytest.raises(HTTPException) as refused:
            storage.resolve_stored(path)
        assert refused.value.status_code == 404, path

    storage.delete_stored_file(str(outside))   # ignored: not ours to delete
    assert outside.read_text() == "secret"


async def test_an_issues_repository_that_is_not_github_is_a_clear_400(client: AsyncClient, auth_headers: dict, project: dict):
    for value in ["https://gitlab.com/acme/shop", "https://evil.example/github.com/acme/shop", "acme"]:
        answer = await client.patch(f"/api/projects/{project['id']}", json={"issues_repo": value}, headers=auth_headers)
        assert answer.status_code == 400 and "GitHub" in answer.json()["detail"], value
    created = await client.post("/api/projects", json={"name": "Other", "issues_repo": "git@gitlab.com:acme/shop.git"}, headers=auth_headers)
    assert created.status_code == 400
    ok = await client.patch(f"/api/projects/{project['id']}", json={"issues_repo": "github.com/acme/shop"}, headers=auth_headers)
    assert ok.status_code == 200 and ok.json()["issues_repo"] == "acme/shop"
    cleared = await client.patch(f"/api/projects/{project['id']}", json={"issues_repo": ""}, headers=auth_headers)
    assert cleared.status_code == 200 and cleared.json()["issues_repo"] is None
