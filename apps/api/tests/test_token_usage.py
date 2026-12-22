"""Token ledger: what runners report, summaries, metrics."""
import pytest
from httpx import AsyncClient

from tests.conftest import start_runner


async def _launch(client: AsyncClient, headers: dict) -> dict:
    return (await start_runner(client, headers, name="Token Runner"))[1]


async def test_runtime_outcome_records_usage(client: AsyncClient, auth_headers: dict, project: dict):
    pid = project["id"]
    resp = await client.post(f"/api/projects/{pid}/tasks", json={"title": "Costed", "position": 0}, headers=auth_headers)
    task_id = resp.json()["id"]

    rt = await _launch(client, auth_headers)
    await client.post(f"/api/agent/run/{pid}", headers=auth_headers)

    payload = (await client.post("/api/agent/poll-next-task", headers=rt)).json()
    run_id = payload["task_run"]["id"]

    resp = await client.post(f"/api/agent/task-runs/{run_id}/outcome", json={
        "outcome": "grooming_complete", "summary": "ready",
        "tokens_in": 10_000, "tokens_out": 2_000, "model": "claude-sonnet-4-6",
    }, headers=rt)
    assert resp.status_code == 200, resp.text

    # Task summary: 10k in / 2k out, shown at API prices (Sonnet 4.6: $3 in, $15 out per million)
    summary = (await client.get(f"/api/tasks/{task_id}/token-summary", headers=auth_headers)).json()
    assert summary["tokens_in"] == 10_000
    assert summary["tokens_out"] == 2_000
    assert summary["cost_usd"] == pytest.approx(0.06, abs=1e-4)
    assert summary["calls"] == 1

    # Project + metrics roll it up
    proj = (await client.get(f"/api/projects/{pid}/token-summary", headers=auth_headers)).json()
    assert proj["tokens_in"] == 10_000
    metrics = (await client.get("/api/overview/metrics", headers=auth_headers)).json()
    assert metrics["total_tokens"] == 12_000
    assert metrics["total_cost_usd"] == pytest.approx(0.06, abs=1e-3)


async def test_cost_named_by_the_ai_cli_wins(client: AsyncClient, auth_headers: dict, project: dict):
    """Claude Code prices its own run (cached tokens included): that figure is kept, not the estimate."""
    pid = project["id"]
    resp = await client.post(f"/api/projects/{pid}/tasks", json={"title": "Priced", "position": 0}, headers=auth_headers)
    task_id = resp.json()["id"]

    rt = await _launch(client, auth_headers)
    await client.post(f"/api/agent/run/{pid}", headers=auth_headers)
    payload = (await client.post("/api/agent/poll-next-task", headers=rt)).json()
    resp = await client.post(f"/api/agent/task-runs/{payload['task_run']['id']}/outcome", json={
        "outcome": "grooming_complete", "summary": "ready",
        "tokens_in": 900_000, "tokens_out": 6_000, "model": "claude-sonnet-4-6", "cost_usd": 0.42,
    }, headers=rt)
    assert resp.status_code == 200, resp.text

    summary = (await client.get(f"/api/tasks/{task_id}/token-summary", headers=auth_headers)).json()
    assert summary["cost_usd"] == pytest.approx(0.42, abs=1e-4)
    assert summary["tokens_in"] == 900_000


async def test_outcome_without_usage_still_works(client: AsyncClient, auth_headers: dict, project: dict):
    """A runner that reports no usage is fine."""
    pid = project["id"]
    resp = await client.post(f"/api/projects/{pid}/tasks", json={"title": "Free", "position": 0}, headers=auth_headers)
    task_id = resp.json()["id"]

    rt = await _launch(client, auth_headers)
    await client.post(f"/api/agent/run/{pid}", headers=auth_headers)
    payload = (await client.post("/api/agent/poll-next-task", headers=rt)).json()

    resp = await client.post(f"/api/agent/task-runs/{payload['task_run']['id']}/outcome",
                             json={"outcome": "grooming_complete", "summary": "ok"}, headers=rt)
    assert resp.status_code == 200

    summary = (await client.get(f"/api/tasks/{task_id}/token-summary", headers=auth_headers)).json()
    assert summary["calls"] == 0 and summary["cost_usd"] == 0
