"""Keep going (the next task starts when one finishes) and what the shell is told to announce."""
from httpx import AsyncClient

from schemas.board import AttentionTaskOut
from services import notices
from tests.conftest import start_runner
from tests.test_graph_engineering import _project, _task, _tasks, _workflow


async def _runner(client: AsyncClient, headers: dict) -> dict:
    """A runner is online, so nothing runs in-process: the test decides when a stage finishes."""
    return (await start_runner(client, headers))[1]


async def _finish_stage(client: AsyncClient, rt: dict, expect_task: str) -> dict:
    payload = (await client.post("/api/agent/poll-next-task", headers=rt)).json()
    assert payload["task"]["id"] == expect_task, payload
    resp = await client.post(f"/api/agent/task-runs/{payload['task_run']['id']}/outcome",
                             json={"outcome": "build_complete", "summary": "done"}, headers=rt)
    assert resp.status_code == 200, resp.text
    return payload["task_run"]


async def _running(client: AsyncClient, headers: dict) -> list[str]:
    return [r["task_id"] for r in (await client.get("/api/overview/running", headers=headers)).json()]


async def _notices(client: AsyncClient, headers: dict, after: int | None = None) -> dict:
    resp = await client.get("/api/overview/notices", params={} if after is None else {"after": after}, headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()


# ── Keep going ────────────────────────────────────────────────────────────────

async def test_without_keep_going_a_finished_task_starts_nothing(client: AsyncClient, auth_headers: dict):
    wf_id, _ = await _workflow(client, auth_headers, ["Build"])
    pid = await _project(client, auth_headers, wf_id)
    first = await _task(client, auth_headers, pid, "First")
    await _task(client, auth_headers, pid, "Second")
    rt = await _runner(client, auth_headers)

    assert (await client.get(f"/api/projects/{pid}", headers=auth_headers)).json()["keep_going"] is False
    await client.post(f"/api/projects/{pid}/tasks/{first['id']}/start", headers=auth_headers)
    await _finish_stage(client, rt, first["id"])

    assert (await _tasks(client, auth_headers, pid))[first["id"]]["status"] == "done"
    assert await _running(client, auth_headers) == []


async def test_keep_going_starts_the_next_task_in_order_one_at_a_time(client: AsyncClient, auth_headers: dict):
    wf_id, _ = await _workflow(client, auth_headers, ["Build"])
    pid = await _project(client, auth_headers, wf_id, keep_going=True)
    first = await _task(client, auth_headers, pid, "First", position=0)
    third = await _task(client, auth_headers, pid, "Third", position=2)
    second = await _task(client, auth_headers, pid, "Second", position=1)
    rt = await _runner(client, auth_headers)

    await client.post(f"/api/projects/{pid}/tasks/{first['id']}/start", headers=auth_headers)
    assert await _running(client, auth_headers) == [first["id"]]

    # One finished task starts one task: the next in the project's order, not all that wait
    await _finish_stage(client, rt, first["id"])
    assert await _running(client, auth_headers) == [second["id"]]
    await _finish_stage(client, rt, second["id"])
    assert await _running(client, auth_headers) == [third["id"]]
    await _finish_stage(client, rt, third["id"])
    assert await _running(client, auth_headers) == []
    assert {t["status"] for t in (await _tasks(client, auth_headers, pid)).values()} == {"done"}


async def test_keep_going_skips_tasks_that_wait_on_others_and_can_be_switched(client: AsyncClient, auth_headers: dict):
    wf_id, _ = await _workflow(client, auth_headers, ["Build"])
    pid = await _project(client, auth_headers, wf_id)
    first = await _task(client, auth_headers, pid, "First", position=0)
    other = await _task(client, auth_headers, pid, "Not started yet", position=3)
    blocked = await _task(client, auth_headers, pid, "Needs the other", position=1, depends_on=[other["id"]])
    free = await _task(client, auth_headers, pid, "Free", position=2)
    rt = await _runner(client, auth_headers)

    resp = await client.patch(f"/api/projects/{pid}", json={"keep_going": True}, headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["keep_going"] is True, resp.text

    await client.post(f"/api/projects/{pid}/tasks/{first['id']}/start", headers=auth_headers)
    await _finish_stage(client, rt, first["id"])
    # "Needs the other" comes first in the order but waits on a task that is not done
    assert await _running(client, auth_headers) == [free["id"]]
    assert blocked["id"] not in await _running(client, auth_headers)

    # Switched off while a task is in work: that task finishes, nothing follows
    resp = await client.patch(f"/api/projects/{pid}", json={"keep_going": False}, headers=auth_headers)
    assert resp.json()["keep_going"] is False
    await _finish_stage(client, rt, free["id"])
    assert await _running(client, auth_headers) == []


async def test_a_released_dependent_counts_as_the_next_task(client: AsyncClient, auth_headers: dict):
    wf_id, _ = await _workflow(client, auth_headers, ["Build"])
    pid = await _project(client, auth_headers, wf_id, keep_going=True)
    first = await _task(client, auth_headers, pid, "Schema", position=0)
    loose = await _task(client, auth_headers, pid, "Loose", position=1)
    dependent = await _task(client, auth_headers, pid, "API", position=2, depends_on=[first["id"]])
    rt = await _runner(client, auth_headers)

    await client.post(f"/api/projects/{pid}/tasks/{first['id']}/start", headers=auth_headers)
    await _finish_stage(client, rt, first["id"])
    # The dependent was released by the finished task: keep going does not start a second one beside it
    assert await _running(client, auth_headers) == [dependent["id"]]
    assert loose["id"] not in await _running(client, auth_headers)


# ── Notices ───────────────────────────────────────────────────────────────────

def _waiting(outcome: str, stage: str | None = "plan", reason: str | None = None) -> AttentionTaskOut:
    return AttentionTaskOut(task_id="t", task_title="Export invoices as CSV", project_id="p", project_name="invoices",
                            run_id="r", outcome=outcome, blocking_reason=reason, blocked_since="", stage_name=stage)


def test_a_waiting_run_is_worded_by_what_it_needs():
    assert notices.waiting_notice(_waiting("build_complete")) == (
        "approval", "Ready for your approval", "Plan: Export invoices as CSV · invoices")
    assert notices.waiting_notice(_waiting("needs_human_input")) == (
        "question", "An engineer needs your answer", "Export invoices as CSV · invoices")
    kind, title, body = notices.waiting_notice(_waiting("failed", "Build", "Claude Code exited 1\n\ntraceback…"))
    assert (kind, title) == ("failed", "A stage failed")
    assert body == "Build: Export invoices as CSV · invoices\nClaude Code exited 1"
    kind, _, body = notices.waiting_notice(_waiting("blocked", None, "x" * 400))
    assert kind == "blocked" and len(body.splitlines()[1]) == notices.REASON_LENGTH


def test_a_finished_task_says_where_the_work_went_and_what_is_next():
    assert notices.finished_body("CSV export", "invoices", None, []) == "CSV export · invoices."
    assert notices.finished_body("CSV export", "invoices", {"landed": True, "into": "main"}, ["PDF export"]) == (
        "CSV export · invoices. Merged into main. Next: PDF export.")
    assert notices.finished_body("CSV export", "invoices", {"landed": False, "reason": "main moved on"}, ["A", "B"]) == (
        "CSV export · invoices. Its branch was not merged: open the task to see why. 2 more tasks started.")


async def test_the_shell_hears_about_new_waiting_runs_and_finished_tasks(client: AsyncClient, auth_headers: dict):
    notices.reset()
    wf_id, ids = await _workflow(client, auth_headers, ["Plan", "Build"])
    resp = await client.patch(f"/api/workflows/{wf_id}/stages/{ids['Plan']}",
                              json={"requires_human_approval": True}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    pid = await _project(client, auth_headers, wf_id, keep_going=True)
    first = await _task(client, auth_headers, pid, "CSV export", position=0)
    second = await _task(client, auth_headers, pid, "PDF export", position=1)
    rt = await _runner(client, auth_headers)

    # The first answer only says where the list stands: a launch announces nothing old
    start = await _notices(client, auth_headers)
    assert start == {"cursor": 0, "waiting": 0, "notices": []}

    await client.post(f"/api/projects/{pid}/tasks/{first['id']}/start", headers=auth_headers)
    assert (await _notices(client, auth_headers, 0))["notices"] == []  # an engineer at work is no news

    run = await _finish_stage(client, rt, first["id"])  # Plan is done and waits at its gate
    update = await _notices(client, auth_headers, 0)
    assert update["waiting"] == 1 and update["cursor"] == 1
    [gate] = update["notices"]
    assert (gate["kind"], gate["title"]) == ("approval", "Ready for your approval")
    assert gate["body"] == f"Plan: CSV export · Graph {wf_id}"
    assert (gate["project_id"], gate["task_id"]) == (pid, first["id"])
    # Asked again with the new cursor: said once, not again
    assert (await _notices(client, auth_headers, update["cursor"]))["notices"] == []

    resp = await client.post(f"/api/task-runs/{run['id']}/approve", json={}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert (await _notices(client, auth_headers, 1))["waiting"] == 0

    await _finish_stage(client, rt, first["id"])  # Build: the task is done and the next one starts
    update = await _notices(client, auth_headers, 1)
    [done] = update["notices"]
    assert (done["kind"], done["title"], done["task_id"]) == ("finished", "Task finished", first["id"])
    assert done["body"] == f"CSV export · Graph {wf_id}. Next: PDF export."
    assert await _running(client, auth_headers) == [second["id"]]


async def test_notifications_switched_off_still_count_what_waits(client: AsyncClient, auth_headers: dict):
    notices.reset()
    wf_id, ids = await _workflow(client, auth_headers, ["Plan"])
    await client.patch(f"/api/workflows/{wf_id}/stages/{ids['Plan']}",
                       json={"requires_human_approval": True}, headers=auth_headers)
    pid = await _project(client, auth_headers, wf_id)
    task = await _task(client, auth_headers, pid, "CSV export")
    rt = await _runner(client, auth_headers)
    prefs = (await client.get("/api/users/me/preferences", headers=auth_headers)).json()["preferences"]
    resp = await client.put("/api/users/me/preferences", json={"preferences": {**prefs, "notifications": False}},
                            headers=auth_headers)
    assert resp.status_code == 200, resp.text

    cursor = (await _notices(client, auth_headers))["cursor"]
    await client.post(f"/api/projects/{pid}/tasks/{task['id']}/start", headers=auth_headers)
    await _finish_stage(client, rt, task["id"])

    update = await _notices(client, auth_headers, cursor)
    assert update["notices"] == [] and update["waiting"] == 1  # the number on the icon still shows it
    # Switched on again: what happened while it was off is not brought up
    await client.put("/api/users/me/preferences", json={"preferences": {**prefs, "notifications": True}},
                     headers=auth_headers)
    assert (await _notices(client, auth_headers, update["cursor"]))["notices"] == []


async def test_notices_need_the_launch_token(client: AsyncClient):
    assert (await client.get("/api/overview/notices")).status_code == 401
