"""Fewer questions, changing a project's workflow part-way, and progress that counts the tasks."""
from types import SimpleNamespace

from httpx import AsyncClient

from tests.test_sdlc_flow import _spec_project, _wait_done, _wait_for_gate


def test_stage_instructions_say_when_to_ask():
    from services import sdlc

    stage = SimpleNamespace(name="Plan", role="plan", stage_instructions=None)
    few = sdlc.stage_instructions(stage)
    assert "## Deciding and asking" in few and "Assumptions" in few
    assert f"At most {sdlc.MAX_BLOCKING_QUESTIONS_PER_RUN} questions" in few
    assert "never an assumption" not in few

    none = sdlc.stage_instructions(stage, "none")
    assert "Do not return open questions" in none and "## Deciding and asking" not in none

    # A stage with its own instructions still gets the rule
    own = sdlc.stage_instructions(SimpleNamespace(name="Ship", role="custom", stage_instructions="Ship it."))
    assert own.startswith("Ship it.") and "## Deciding and asking" in own


async def _apply(task_id: str, project_id: str, questions: list[dict]) -> None:
    from db.session import AsyncSessionLocal
    from models.project import Project
    from models.task import Task
    from services import sdlc

    async with AsyncSessionLocal() as db:
        await sdlc.apply_artifacts(db, await db.get(Task, task_id), await db.get(Project, project_id),
                                   sdlc.StageArtifacts.from_payload({"open_questions": questions}))
        await db.commit()


async def test_a_run_holds_a_task_up_with_three_questions_at_most(client: AsyncClient, auth_headers: dict, project: dict):
    task = (await client.post(f"/api/projects/{project['id']}/tasks", json={"title": "Notes app"}, headers=auth_headers)).json()
    await _apply(task["id"], project["id"], [{"question": f"Question {i}?", "owner": "You"} for i in range(1, 6)])

    listed = (await client.get(f"/api/tasks/{task['id']}/questions", headers=auth_headers)).json()
    assert {q["question"]: q["blocking"] for q in listed} == {
        "Question 1?": True, "Question 2?": True, "Question 3?": True, "Question 4?": False, "Question 5?": False,
    }


async def test_questions_switched_off_never_block(client: AsyncClient, auth_headers: dict, project: dict):
    prefs = (await client.get("/api/users/me/preferences", headers=auth_headers)).json()["preferences"]
    resp = await client.put("/api/users/me/preferences", json={"preferences": {**prefs, "questions": "none"}},
                            headers=auth_headers)
    assert resp.status_code == 200, resp.text
    task = (await client.post(f"/api/projects/{project['id']}/tasks", json={"title": "Notes app"}, headers=auth_headers)).json()
    await _apply(task["id"], project["id"], [{"question": "Which folder?", "owner": "You"}])

    listed = (await client.get(f"/api/tasks/{task['id']}/questions", headers=auth_headers)).json()
    assert [q["blocking"] for q in listed] == [False]

    from db.session import AsyncSessionLocal
    from models.project import Project
    from services import sdlc
    async with AsyncSessionLocal() as db:
        assert await sdlc.question_mode(db, await db.get(Project, project["id"])) == "none"


async def test_changing_the_workflow_restarts_tasks_that_are_part_way(client: AsyncClient, auth_headers: dict):
    pid, task_id, project = await _spec_project(client, auth_headers)
    assert (await client.post(f"/api/agent/run/{pid}", headers=auth_headers)).status_code == 202
    gate = await _wait_for_gate(client, auth_headers, task_id, "Refine spec")

    resp = await client.post("/api/workflows/from-template", json={"template_key": "fix-and-verify"}, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    fix = resp.json()
    assert [s["role"] for s in fix["stages"]] == ["build", "verify"]

    resp = await client.patch(f"/api/projects/{pid}", json={"workflow_id": fix["id"]}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["workflow_id"] == fix["id"]

    # The old gate is set aside, not approved; what the task has so far stays
    runs = {r["id"]: r for r in (await client.get(f"/api/tasks/{task_id}/runs", headers=auth_headers)).json()}
    assert runs[gate["id"]]["approval_required"] is False and runs[gate["id"]]["approved_at"] is None
    kinds = {d["kind"] for d in (await client.get(f"/api/tasks/{task_id}/documents", headers=auth_headers)).json()}
    assert {"analysis", "spec"} <= kinds
    # The question the old workflow raised is still there, and no longer holds anything up
    questions = (await client.get(f"/api/tasks/{task_id}/questions", headers=auth_headers)).json()
    assert [(q["status"], q["blocking"]) for q in questions] == [("open", False)]

    # It runs through the new workflow from its first stage, without another start
    test_gate = await _wait_for_gate(client, auth_headers, task_id, "Test")
    resp = await client.post(f"/api/task-runs/{test_gate['id']}/approve", json={}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    await _wait_done(client, auth_headers, pid, task_id)


async def test_progress_counts_the_tasks(client: AsyncClient, auth_headers: dict, project: dict):
    pid = project["id"]
    first = (await client.post(f"/api/projects/{pid}/tasks", json={"title": "One"}, headers=auth_headers)).json()
    resp = await client.patch(f"/api/projects/{pid}/tasks/{first['id']}", json={"status": "done"}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert (await client.get(f"/api/projects/{pid}", headers=auth_headers)).json()["progress"] == 100

    # A task added afterwards counts at once: one of two is done
    await client.post(f"/api/projects/{pid}/tasks", json={"title": "Two"}, headers=auth_headers)
    assert (await client.get(f"/api/projects/{pid}", headers=auth_headers)).json()["progress"] == 50
    listed = (await client.get("/api/projects", headers=auth_headers)).json()
    assert next(p for p in listed if p["id"] == pid)["progress"] == 50


def _git(folder, *args: str) -> str:
    import subprocess
    done = subprocess.run(["git", "-C", str(folder), "-c", "user.name=Test", "-c", "user.email=test@localhost", *args],
                          capture_output=True, text=True, check=True)
    return done.stdout.strip()


def test_a_new_folder_is_a_repository_with_a_first_commit(tmp_path):
    from services import local_repo

    assert local_repo.folder_name("  Listn: notes & voice!  ") == "Listn-notes-voice"
    assert local_repo.folder_name("///") == "project"

    folder = local_repo.create(str(tmp_path), "Listn app")
    assert folder.endswith("/Listn-app")
    checked = local_repo.inspect(folder)
    assert checked["branch"] == "main" and checked["files"] == 0

    # The name is taken and holds something: the next project of that name gets its own folder
    assert local_repo.create(str(tmp_path), "Listn app").endswith("/Listn-app-2")


def test_finished_work_is_fast_forwarded_into_main(tmp_path):
    from services import local_repo

    folder = local_repo.create(str(tmp_path), "shop")
    # No task branch: a task that changed no code. Nothing to do and nothing to say.
    assert local_repo.land(folder, "gravel/task-none", "main") == {"landed": False, "already": False, "reason": ""}

    _git(folder, "checkout", "-q", "-b", "gravel/task-1")
    (tmp_path / "shop" / "app.py").write_text("print('hello')\n")
    _git(folder, "add", "-A")
    _git(folder, "commit", "-q", "-m", "Add the app")
    _git(folder, "checkout", "-q", "main")
    assert not (tmp_path / "shop" / "app.py").exists()

    # The folder is on main: its files move with the branch
    assert local_repo.land(folder, "gravel/task-1", "main")["landed"] is True
    assert (tmp_path / "shop" / "app.py").read_text() == "print('hello')\n"
    assert local_repo.land(folder, "gravel/task-1", "main") == {"landed": True, "already": True, "reason": ""}

    # main moved on meanwhile: the branch is left alone and the reason is given
    _git(folder, "checkout", "-q", "-b", "gravel/task-2", "HEAD~1")
    (tmp_path / "shop" / "other.py").write_text("x = 1\n")
    _git(folder, "add", "-A")
    _git(folder, "commit", "-q", "-m", "Other work")
    result = local_repo.land(folder, "gravel/task-2", "main")
    assert result["landed"] is False and "main has commits" in result["reason"]

    # Checked out elsewhere: main still moves forward, without touching the files of the other branch
    _git(folder, "checkout", "-q", "-b", "gravel/task-3", "main")
    (tmp_path / "shop" / "third.py").write_text("y = 2\n")
    _git(folder, "add", "-A")
    _git(folder, "commit", "-q", "-m", "Third")
    _git(folder, "checkout", "-q", "gravel/task-2")
    assert local_repo.land(folder, "gravel/task-3", "main")["landed"] is True
    assert _git(folder, "rev-parse", "main") == _git(folder, "rev-parse", "gravel/task-3")


async def test_a_new_project_gets_a_folder_when_a_runner_takes_its_first_run(client: AsyncClient, auth_headers: dict):
    import os

    from tests.test_runtime_protocol import _launch_engineer

    pid = (await client.post("/api/projects", json={"name": "Notes app"}, headers=auth_headers)).json()["id"]
    await client.post(f"/api/projects/{pid}/tasks", json={"title": "First screen", "position": 0}, headers=auth_headers)
    _, launch = await _launch_engineer(client, auth_headers)
    rt_headers = {"Authorization": f"Bearer {launch['runtime_token']}"}
    assert (await client.post(f"/api/agent/run/{pid}", headers=auth_headers)).status_code == 202

    payload = (await client.post("/api/agent/poll-next-task", headers=rt_headers)).json()
    folder = payload["project"]["repo_url"]
    assert folder and folder.startswith(os.path.realpath(os.environ["PROJECTS_DIR"])) and folder.endswith("Notes-app")
    assert os.path.isdir(os.path.join(folder, ".git"))
    assert "Never create the project in another folder" in payload["bundle"]["PROJECT_CONTEXT.md"]
    project = (await client.get(f"/api/projects/{pid}", headers=auth_headers)).json()
    assert project["repo_url"] == folder and project["default_branch"] == "main"
