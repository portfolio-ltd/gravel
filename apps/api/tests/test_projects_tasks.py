from httpx import AsyncClient


async def test_project_crud_with_repo(client: AsyncClient, auth_headers: dict):
    resp = await client.post("/api/projects", json={
        "name": "Repo Project",
        "repo_url": "https://github.com/acme/site",
        "default_branch": "develop",
    }, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    project = resp.json()
    assert project["repo_url"] == "https://github.com/acme/site"
    assert project["default_branch"] == "develop"

    resp = await client.patch(f"/api/projects/{project['id']}", json={"default_branch": "main"}, headers=auth_headers)
    assert resp.status_code == 200
    assert resp.json()["default_branch"] == "main"



async def test_task_crud_and_progress(client: AsyncClient, auth_headers: dict, project: dict):
    pid = project["id"]
    ids = []
    for i in range(2):
        resp = await client.post(f"/api/projects/{pid}/tasks", json={
            "title": f"Task {i}", "description": "d", "position": i,
        }, headers=auth_headers)
        assert resp.status_code == 201, resp.text
        ids.append(resp.json()["id"])

    resp = await client.patch(f"/api/projects/{pid}/tasks/{ids[0]}", json={"status": "done"}, headers=auth_headers)
    assert resp.status_code == 200

    resp = await client.get(f"/api/projects/{pid}", headers=auth_headers)
    assert resp.json()["progress"] == 50


async def test_board_and_metrics(client: AsyncClient, auth_headers: dict, project: dict):
    pid = project["id"]
    await client.post(f"/api/projects/{pid}/tasks", json={"title": "T", "position": 0}, headers=auth_headers)

    resp = await client.get("/api/board", headers=auth_headers)
    assert resp.status_code == 200
    cols = {c["status"]: len(c["tasks"]) for c in resp.json()["columns"]}
    assert cols["pending"] == 1

    resp = await client.get("/api/overview/metrics", headers=auth_headers)
    assert resp.status_code == 200
    m = resp.json()
    assert m["total_projects"] == 1 and m["total_tasks"] == 1


async def test_calls_need_the_local_token(client: AsyncClient, auth_headers: dict):
    """The API is for the desktop app's own window and runner: no token, no access."""
    assert (await client.get("/api/projects")).status_code == 401
    assert (await client.get("/api/projects", headers={"Authorization": "Bearer guess"})).status_code == 401
    me = await client.get("/api/users/me", headers=auth_headers)
    assert me.status_code == 200 and me.json()["email"] == "you@gravel.local"
    # The same person every time: one local user, one workspace
    assert (await client.get("/api/users/me", headers=auth_headers)).json()["id"] == me.json()["id"]


def test_ui_files_resolve_inside_the_web_folder_only(tmp_path):
    import web_static
    root = tmp_path / "out"
    (root / "workflows").mkdir(parents=True)
    (root / "index.html").write_text("root")
    (root / "home.html").write_text("home")
    (root / "workflows" / "edit.html").write_text("edit")
    (tmp_path / "secret.key").write_text("k")
    assert web_static.resolve(root, "").name == "index.html"
    assert web_static.resolve(root, "home").name == "home.html"
    assert web_static.resolve(root, "/workflows/edit").name == "edit.html"
    assert web_static.resolve(root, "nope") is None
    assert web_static.resolve(root, "../secret.key") is None
    assert web_static.resolve(root, "workflows/../../secret.key") is None


async def test_rename_project(client: AsyncClient, auth_headers: dict, project: dict):
    pid = project["id"]
    resp = await client.patch(f"/api/projects/{pid}", json={"name": "  Meeting   notes app "}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["name"] == "Meeting notes app"
    listed = (await client.get("/api/projects", headers=auth_headers)).json()
    assert [p["name"] for p in listed if p["id"] == pid] == ["Meeting notes app"]

    # A project keeps a name: blank and overlong ones are refused and nothing changes
    for bad in ("", "   ", "x" * 201):
        resp = await client.patch(f"/api/projects/{pid}", json={"name": bad}, headers=auth_headers)
        assert resp.status_code == 400, (bad[:10], resp.text)
    assert (await client.get(f"/api/projects/{pid}", headers=auth_headers)).json()["name"] == "Meeting notes app"
