"""Runners, and model calls answered through a runner when there is no API key."""
import asyncio
from datetime import datetime, timedelta, timezone

from httpx import AsyncClient

from config import settings
from db.session import AsyncSessionLocal
from models.engineer import EngineerRuntime
from services import runners
from services.llm import call_llm, pick_provider


async def _token(client: AsyncClient, headers: dict, name: str = "laptop") -> dict:
    """Runners register as the local user, with the desktop app's own token."""
    return {"token": headers["Authorization"].removeprefix("Bearer ")}


async def _register(client: AsyncClient, token: str, **body) -> dict:
    resp = await client.post("/api/runners/register", json={"host_label": "mbp", **body},
                             headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 201, resp.text
    return resp.json()


# ── Runners ───────────────────────────────────────────────────────────────────

async def test_runner_takes_runs_and_shows_as_an_engineer(client: AsyncClient, auth_headers: dict):
    token = (await _token(client, auth_headers))["token"]
    first = (await client.post("/api/projects", json={"name": "First"}, headers=auth_headers)).json()
    await client.post(f"/api/projects/{first['id']}/tasks", json={"title": "A task"}, headers=auth_headers)

    runner = await _register(client, token, executor="codex")
    assert runner["engineer_name"] == "mbp"
    rt = {"Authorization": f"Bearer {runner['runtime_token']}"}
    assert (await client.post(f"/api/agent/run/{first['id']}", headers=auth_headers)).status_code == 202

    payload = (await client.post("/api/agent/poll-next-task", headers=rt)).json()
    assert payload["project"]["id"] == first["id"]
    await client.post(f"/api/agent/task-runs/{payload['task_run']['id']}/outcome",
                      json={"outcome": "grooming_complete", "summary": "ok"}, headers=rt)
    assert (await client.post("/api/agent/poll-next-task", headers=rt)).json()["task_run"] is None

    # The engineers list shows it online; stopping takes it offline
    engineers = (await client.get("/api/engineers", headers=auth_headers)).json()
    listed = next(r for e in engineers for r in e["runtimes"] if r["id"] == runner["runtime_id"])
    assert listed["online"] and listed["executor"] == "codex" and listed["host_label"] == "mbp"
    assert (await client.post("/api/agent/runner/stop", headers=rt)).status_code == 204
    assert (await client.post("/api/agent/poll-next-task", headers=rt)).status_code == 401
    assert (await client.post("/api/runners/register", json={"executor": "opencode"}, headers=auth_headers)).status_code == 400


async def test_stale_runner_is_offline(client: AsyncClient, auth_headers: dict):
    token = (await _token(client, auth_headers))["token"]
    runner = await _register(client, token)
    async with AsyncSessionLocal() as db:
        rt = await db.get(EngineerRuntime, runner["runtime_id"])
        assert rt.online
        rt.started_at = rt.last_heartbeat_at = datetime.now(timezone.utc) - timedelta(minutes=10)
        await db.commit()
        rt = await db.get(EngineerRuntime, runner["runtime_id"])
        assert not rt.online
        user_id = rt.owner_user_id
        assert await runners.online_runner(db, user_id) is None
        assert "runner" not in await runners.llm_keys(db, await db.get(runners.User, user_id))


async def test_keyless_model_call_goes_through_the_runner(client: AsyncClient, auth_headers: dict, monkeypatch):
    monkeypatch.setattr(settings, "RUNNER_JOB_TIMEOUT_SECONDS", 15)
    token = (await _token(client, auth_headers))["token"]
    runner = await _register(client, token)
    rt = {"Authorization": f"Bearer {runner['runtime_token']}"}
    async with AsyncSessionLocal() as db:
        user = await db.get(runners.User, (await db.get(EngineerRuntime, runner["runtime_id"])).owner_user_id)
        keys = await runners.llm_keys(db, user)
    assert keys == {"runner": user.id} and pick_provider(keys, "claude-opus-5-5") == "runner"

    async def fake_runner():
        for _ in range(40):
            job = (await client.post("/api/agent/poll-next-job", headers=rt)).json()["job"]
            if job:
                assert job["prompt"] == "Split this PRD" and job["json_schema"] == {"type": "object"}
                resp = await client.post(f"/api/agent/jobs/{job['id']}/result",
                                         json={"text": '{"ok": true}', "tokens_in": 10, "tokens_out": 3}, headers=rt)
                assert resp.status_code == 204
                return
            await asyncio.sleep(0.25)
        raise AssertionError("no job appeared")

    result, _ = await asyncio.gather(
        call_llm("runner", "claude-opus-5-5", keys, "Split this PRD", json_schema={"type": "object"}),
        fake_runner(),
    )
    assert result.text == '{"ok": true}' and result.model == "runner/claude-opus-5-5" and result.tokens_in == 10


async def test_keyless_runs_wait_for_the_runner(client: AsyncClient, auth_headers: dict):
    token = (await _token(client, auth_headers))["token"]
    runner = await _register(client, token)
    rt = {"Authorization": f"Bearer {runner['runtime_token']}"}
    await client.post("/api/agent/runner/stop", headers=rt)  # set up once, now offline

    project = (await client.post("/api/projects", json={"name": "Keyless"}, headers=auth_headers)).json()
    task = (await client.post(f"/api/projects/{project['id']}/tasks", json={"title": "Wait"}, headers=auth_headers)).json()
    await client.post(f"/api/agent/run/{project['id']}", headers=auth_headers)
    await asyncio.sleep(1.5)
    runs = (await client.get(f"/api/tasks/{task['id']}/runs", headers=auth_headers)).json()
    assert len(runs) == 1 and runs[0]["claimed_at"] is None and runs[0]["outcome"] is None  # not simulated

    # The runner comes back and picks it up
    again = await _register(client, token)
    payload = (await client.post("/api/agent/poll-next-task",
                                 headers={"Authorization": f"Bearer {again['runtime_token']}"})).json()
    assert payload["task"]["id"] == task["id"]


async def test_restarting_on_the_same_machine_retires_the_old_runner(client: AsyncClient, auth_headers: dict):
    token = (await _token(client, auth_headers))["token"]
    first = await _register(client, token)
    second = await _register(client, token)
    elsewhere = await _register(client, token, host_label="desktop")
    async with AsyncSessionLocal() as db:
        assert not (await db.get(EngineerRuntime, first["runtime_id"])).is_active
        assert (await db.get(EngineerRuntime, second["runtime_id"])).is_active
        assert (await db.get(EngineerRuntime, elsewhere["runtime_id"])).is_active
    old = {"Authorization": f"Bearer {first['runtime_token']}"}
    assert (await client.post("/api/agent/poll-next-task", headers=old)).status_code == 401


async def test_run_on_my_machine_waits_even_without_a_runner_yet(client: AsyncClient, auth_headers: dict):
    """An AI CLI as the engine: the task is queued for a runner that isn't up yet, never run in the app."""
    await client.put("/api/users/me/preferences", json={"preferences": {"runOn": "machine"}}, headers=auth_headers)
    project = (await client.post("/api/projects", json={"name": "First"}, headers=auth_headers)).json()
    task = (await client.post(f"/api/projects/{project['id']}/tasks", json={"title": "Hello"}, headers=auth_headers)).json()
    started = await client.post(f"/api/projects/{project['id']}/tasks/{task['id']}/start", headers=auth_headers)
    assert started.status_code == 202 and started.json()["executor"] == "runner_wait"
    await asyncio.sleep(1.5)
    runs = (await client.get(f"/api/tasks/{task['id']}/runs", headers=auth_headers)).json()
    assert len(runs) == 1 and runs[0]["claimed_at"] is None and runs[0]["outcome"] is None

    token = (await _token(client, auth_headers))["token"]
    runner = await _register(client, token)
    payload = (await client.post("/api/agent/poll-next-task",
                                 headers={"Authorization": f"Bearer {runner['runtime_token']}"})).json()
    assert payload["task"]["id"] == task["id"]


async def test_switching_the_engine_off_lets_the_runner_sign_off(client: AsyncClient, auth_headers: dict, monkeypatch):
    """Saving the engine choice stops the runner, and the stopping runner reports back
    over HTTP while that save is still in flight: the save must not hold the database."""
    from services import local_runner
    from tests.conftest import start_runner

    _, runner_headers = await start_runner(client, auth_headers)
    seen: dict = {}

    async def sync(preferences):
        seen["stop"] = (await client.post("/api/agent/runner/stop", headers=runner_headers)).status_code
        return local_runner.status()

    monkeypatch.setattr(local_runner, "sync", sync)
    resp = await client.put("/api/users/me/preferences", json={"preferences": {"runOn": None}}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert seen["stop"] < 300
    assert (await client.get("/api/users/me/preferences", headers=auth_headers)).json()["preferences"] == {"runOn": None}
