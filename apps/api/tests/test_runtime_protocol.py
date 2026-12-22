"""Runner protocol: registration token, poll/claim, heartbeat, outcome."""
from httpx import AsyncClient

from tests.conftest import start_runner


async def _launch_engineer(client: AsyncClient, headers: dict) -> tuple[str, dict]:
    """(engineer id, {"runtime_token": …}) for a freshly registered runner."""
    registration, _ = await start_runner(client, headers, name="Runtime Rita")
    return registration["engineer_id"], registration


async def test_poll_claim_outcome_cycle(client: AsyncClient, auth_headers: dict, project: dict):
    pid = project["id"]
    resp = await client.post(f"/api/projects/{pid}/tasks", json={"title": "Runtime task", "position": 0}, headers=auth_headers)
    task_id = resp.json()["id"]

    # Launch first so the in-process executor stays out of the way
    _, launch = await _launch_engineer(client, auth_headers)
    rt_headers = {"Authorization": f"Bearer {launch['runtime_token']}"}

    resp = await client.post(f"/api/agent/run/{pid}", headers=auth_headers)
    assert resp.status_code == 202

    # Claim the grooming run
    resp = await client.post("/api/agent/poll-next-task", headers=rt_headers)
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    assert payload["task_run"]["phase"] == "grooming"
    assert payload["task"]["id"] == task_id
    assert "TASK.md" in payload["bundle"]
    assert "STAGE_INSTRUCTIONS.md" in payload["bundle"]
    run_id = payload["task_run"]["id"]

    # One run per runtime: a second poll comes back empty
    resp = await client.post("/api/agent/poll-next-task", headers=rt_headers)
    assert resp.json()["task_run"] is None

    # Heartbeats and logs use the runtime token
    resp = await client.post(f"/api/agent/task-runs/{run_id}/heartbeat", headers=rt_headers)
    assert resp.status_code == 200
    resp = await client.post(f"/api/agent/task-runs/{run_id}/logs", json={"message": "working"}, headers=rt_headers)
    assert resp.status_code == 200

    # Report the phase outcome → approval gate
    resp = await client.post(f"/api/agent/task-runs/{run_id}/outcome", json={
        "outcome": "grooming_complete", "summary": "Task is ready to build.",
    }, headers=rt_headers)
    assert resp.status_code == 200

    resp = await client.get(f"/api/tasks/{task_id}/runs", headers=auth_headers)
    run = resp.json()[0]
    assert run["outcome"] == "grooming_complete"
    assert run["approval_required"] is True

    # The claim was released — after approval the runtime can pick up the build run
    resp = await client.post(f"/api/task-runs/{run_id}/approve", json={}, headers=auth_headers)
    assert resp.status_code == 200
    resp = await client.post("/api/agent/poll-next-task", headers=rt_headers)
    assert resp.json()["task_run"]["phase"] == "build"


async def test_agent_endpoints_reject_bad_tokens(client: AsyncClient, auth_headers: dict):
    resp = await client.post("/api/agent/poll-next-task")
    assert resp.status_code == 401
    resp = await client.post("/api/agent/poll-next-task", headers={"Authorization": "Bearer bogus"})
    assert resp.status_code == 401
    # The app's own token is not a runner token
    resp = await client.post("/api/agent/poll-next-task", headers=auth_headers)
    assert resp.status_code == 401


async def test_stopping_a_runner_requeues_its_run(client: AsyncClient, auth_headers: dict, project: dict):
    pid = project["id"]
    await client.post(f"/api/projects/{pid}/tasks", json={"title": "Requeue me", "position": 0}, headers=auth_headers)
    _, rt_headers = await start_runner(client, auth_headers)

    await client.post(f"/api/agent/run/{pid}", headers=auth_headers)
    claimed = (await client.post("/api/agent/poll-next-task", headers=rt_headers)).json()["task_run"]
    assert claimed is not None

    # The runner stops mid-run (the app quit): its token dies and the run goes back in the queue
    assert (await client.post("/api/agent/runner/stop", headers=rt_headers)).status_code == 204
    assert (await client.post("/api/agent/poll-next-task", headers=rt_headers)).status_code == 401
    running = (await client.get("/api/overview/running", headers=auth_headers)).json()
    assert [(r["run_id"], r["state"]) for r in running] == [(claimed["id"], "queued")]

    # The next runner picks the same run up
    _, rt2 = await start_runner(client, auth_headers)
    assert (await client.post("/api/agent/poll-next-task", headers=rt2)).json()["task_run"]["id"] == claimed["id"]


async def test_a_runner_that_went_quiet_gives_its_run_back(client: AsyncClient, auth_headers: dict, project: dict):
    """The app was quit, or the process killed, mid-run: recovery retires the runner and requeues the run."""
    from datetime import datetime, timedelta, timezone

    from db.session import AsyncSessionLocal
    from models.engineer import EngineerRuntime
    from models.task_run import TaskRun
    from services import runners

    pid = project["id"]
    await client.post(f"/api/projects/{pid}/tasks", json={"title": "Interrupted", "position": 0}, headers=auth_headers)
    registration, rt_headers = await start_runner(client, auth_headers)
    await client.post(f"/api/agent/run/{pid}", headers=auth_headers)
    run_id = (await client.post("/api/agent/poll-next-task", headers=rt_headers)).json()["task_run"]["id"]

    async with AsyncSessionLocal() as db:  # a live runner keeps its run
        assert await runners.recover(db) == set()
        runtime = await db.get(EngineerRuntime, registration["runtime_id"])
        runtime.last_heartbeat_at = runtime.started_at = datetime.now(timezone.utc) - timedelta(minutes=10)
        await db.commit()
    async with AsyncSessionLocal() as db:
        assert await runners.recover(db) == {pid}
        await db.commit()
        run = await db.get(TaskRun, run_id)
        assert run.claimed_at is None and run.engineer_id is None
        assert not (await db.get(EngineerRuntime, registration["runtime_id"])).is_active

    # A run the app itself was executing only goes back after a restart
    async with AsyncSessionLocal() as db:
        run = await db.get(TaskRun, run_id)
        run.claimed_at = datetime.now(timezone.utc)
        await db.commit()
        assert await runners.recover(db) == set()
        assert await runners.recover(db, restarted=True) == {pid}
