"""Regression tests for the defects found in the December 2026 audit."""
import asyncio
from pathlib import Path

import pytest
from httpx import AsyncClient

from db.session import AsyncSessionLocal
from models.project import Project
from models.task import Task
from services import downloads, parser, task_graph, ws_manager
from services.llm import LLMResult
from tests.conftest import start_runner


async def _task(client: AsyncClient, headers: dict, pid: str, title: str, **extra) -> dict:
    resp = await client.post(f"/api/projects/{pid}/tasks", json={"title": title, **extra}, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def _workflow_project(client: AsyncClient, headers: dict, name: str = "Flow") -> dict:
    meta = (await client.get("/api/meta", headers=headers)).json()
    resp = await client.post("/api/projects", json={"name": name, "workflow_template": meta["workflow_templates"][0]["key"]},
                             headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def _runs(client: AsyncClient, headers: dict, task_id: str) -> list[dict]:
    return (await client.get(f"/api/tasks/{task_id}/runs", headers=headers)).json()


async def _wait_for(check, seconds: float = 15):
    for _ in range(int(seconds / 0.25)):
        value = await check()
        if value:
            return value
        await asyncio.sleep(0.25)
    return await check()


def _tiny_pdf(text: str) -> bytes:
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1) + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref)


async def test_new_tasks_go_to_the_end(client: AsyncClient, auth_headers: dict, project: dict):
    for title in ("First", "Second", "Third"):
        await _task(client, auth_headers, project["id"], title)
    tasks = (await client.get(f"/api/projects/{project['id']}/tasks", headers=auth_headers)).json()
    assert [(t["title"], t["position"]) for t in tasks] == [("First", 0), ("Second", 1), ("Third", 2)]


async def test_a_repository_can_be_cleared(client: AsyncClient, auth_headers: dict):
    project = (await client.post("/api/projects", json={"name": "Repo", "repo_url": "https://github.com/acme/site"},
                                 headers=auth_headers)).json()
    resp = await client.patch(f"/api/projects/{project['id']}", json={"name": "Renamed"}, headers=auth_headers)
    assert resp.json()["repo_url"] == "https://github.com/acme/site"  # not sent: kept
    resp = await client.patch(f"/api/projects/{project['id']}", json={"repo_url": None}, headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["repo_url"] is None


async def test_board_of_an_unknown_project_is_not_found(client: AsyncClient, auth_headers: dict):
    assert (await client.get("/api/projects/no-such-project/board", headers=auth_headers)).status_code == 404


async def test_map_links_lead_to_pages_that_exist(client: AsyncClient, auth_headers: dict, project: dict):
    await _task(client, auth_headers, project["id"], "Mapped task")
    await client.post("/api/knowledge", json={"kind": "wiki", "title": "Glossary", "body_markdown": "x"}, headers=auth_headers)
    await client.post("/api/prds", json={"title": "Payments", "summary": "s", "body_markdown": "b"}, headers=auth_headers)
    nodes = (await client.get("/api/map", headers=auth_headers)).json()["nodes"]
    starts = {"knowledge": "/knowledge/entry?id=", "prd": "/prds/view?id=", "project": "/projects?project=", "task": "/board?project="}
    seen = set()
    for node in nodes:
        if node["type"] in starts:
            assert node["href"].startswith(starts[node["type"]]), node
            seen.add(node["type"])
    assert seen == set(starts)


async def test_deleting_a_row_follows_the_schema(client: AsyncClient, auth_headers: dict):
    project = await _workflow_project(client, auth_headers)
    task = await _task(client, auth_headers, project["id"], "Tagged")

    # A tag leaves its tasks
    tag = (await client.post("/api/tags", json={"name": "Temp"}, headers=auth_headers)).json()
    await client.patch(f"/api/tasks/{task['id']}/tags", json={"tag_ids": [tag["id"]]}, headers=auth_headers)
    assert (await client.delete(f"/api/tags/{tag['id']}", headers=auth_headers)).status_code == 204
    tasks = (await client.get(f"/api/projects/{project['id']}/tasks", headers=auth_headers)).json()
    assert tasks[0]["tags"] == []

    # A deleted engineer no longer holds a stage (its runs would never be claimed)
    await start_runner(client, auth_headers)
    engineer = (await client.get("/api/engineers", headers=auth_headers)).json()[0]
    workflow = (await client.get(f"/api/workflows/{project['workflow_id']}", headers=auth_headers)).json()
    stage = workflow["stages"][0]
    resp = await client.patch(f"/api/workflows/{workflow['id']}/stages/{stage['id']}",
                              json={"assigned_engineer_id": engineer["id"]}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert (await client.delete(f"/api/engineers/{engineer['id']}", headers=auth_headers)).status_code == 204
    workflow = (await client.get(f"/api/workflows/{workflow['id']}", headers=auth_headers)).json()
    assert workflow["stages"][0]["assigned_engineer_id"] is None

    # A deleted project takes its own knowledge with it
    await client.post("/api/knowledge", json={"kind": "decision", "title": "Only here", "body_markdown": "x",
                                              "project_id": project["id"]}, headers=auth_headers)
    assert (await client.delete(f"/api/projects/{project['id']}", headers=auth_headers)).status_code == 204
    entries = (await client.get("/api/knowledge", headers=auth_headers)).json()
    assert "Only here" not in [e["title"] for e in entries]


async def test_key_engine_without_a_key_gives_sample_output_after_a_runner_existed(
        client: AsyncClient, auth_headers: dict, project: dict):
    _, runner = await start_runner(client, auth_headers)
    await client.post("/api/agent/runner/stop", headers=runner)  # a runner registered once and is gone
    resp = await client.put("/api/users/me/preferences", json={"preferences": {"runOn": "key"}}, headers=auth_headers)
    assert resp.status_code == 200, resp.text

    task = await _task(client, auth_headers, project["id"], "Sample")
    await client.post(f"/api/projects/{project['id']}/tasks/{task['id']}/start", headers=auth_headers)

    async def finished():
        runs = await _runs(client, auth_headers, task["id"])
        return runs if runs and any(r["outcome"] for r in runs) else None
    runs = await _wait_for(finished)
    assert runs, "the run never finished: it was left waiting for a runner"


async def test_a_task_waiting_for_approval_is_not_started_again(client: AsyncClient, auth_headers: dict):
    project = await _workflow_project(client, auth_headers)
    task = await _task(client, auth_headers, project["id"], "Gated")
    await client.post(f"/api/projects/{project['id']}/tasks/{task['id']}/start", headers=auth_headers)

    async def gated():
        return [r for r in await _runs(client, auth_headers, task["id"]) if r["approval_required"] and not r["approved_at"]]
    waiting = await _wait_for(gated)
    assert len(waiting) == 1

    async with AsyncSessionLocal() as db:
        assert await task_graph.queue_task(db, await db.get(Task, task["id"]), await db.get(Project, project["id"])) is False
        await db.rollback()

    # A restart replaces the run that waited: it leaves Attention
    assert (await client.post(f"/api/tasks/{task['id']}/retry", headers=auth_headers)).status_code == 200
    runs = {r["id"]: r for r in await _runs(client, auth_headers, task["id"])}
    assert runs[waiting[0]["id"]]["approval_required"] is False


async def test_parsing_a_prd_never_invents_tasks_or_drops_started_ones(
        client: AsyncClient, auth_headers: dict, project: dict, monkeypatch: pytest.MonkeyPatch):
    pid = project["id"]
    started = await _task(client, auth_headers, pid, "Already started")
    await _task(client, auth_headers, pid, "Untouched")
    resp = await client.post("/api/files/upload", data={"project_id": pid, "file_type": "prd"},
                             files={"file": ("prd.md", b"# PRD\n\nExport invoices.\n", "text/markdown")}, headers=auth_headers)
    assert resp.status_code == 200, resp.text

    # No engine: an error, and nothing is replaced
    resp = await client.post("/api/agent/parse", json={"project_id": pid}, headers=auth_headers)
    assert resp.status_code == 400 and "engine" in resp.json()["detail"]
    assert len((await client.get(f"/api/projects/{pid}/tasks", headers=auth_headers)).json()) == 2

    await start_runner(client, auth_headers)  # online, so the started task's run waits unclaimed
    await client.post(f"/api/projects/{pid}/tasks/{started['id']}/start", headers=auth_headers)

    async def fake_call_llm(provider, model, keys, prompt, **kwargs):
        return LLMResult(text='[{"title": null}, {"title": "Export CSV", "priority": null}, "noise"]',
                         model="claude-haiku-5-5", tokens_in=10, tokens_out=5)
    monkeypatch.setattr(parser, "call_llm", fake_call_llm)
    monkeypatch.setattr(parser, "pick_provider", lambda keys, model: "anthropic")

    resp = await client.post("/api/agent/parse", json={"project_id": pid}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    titles = [t["title"] for t in (await client.get(f"/api/projects/{pid}/tasks", headers=auth_headers)).json()]
    assert titles == ["Already started", "Export CSV"]

    async def failing(provider, model, keys, prompt, **kwargs):
        raise RuntimeError("boom")
    monkeypatch.setattr(parser, "call_llm", failing)
    resp = await client.post("/api/agent/parse", json={"project_id": pid}, headers=auth_headers)
    assert resp.status_code == 502
    assert len((await client.get(f"/api/projects/{pid}/tasks", headers=auth_headers)).json()) == 2


def test_a_pdf_prd_is_read_as_text(tmp_path: Path):
    (tmp_path / "prd.pdf").write_bytes(_tiny_pdf("Invoices must export to CSV"))
    (tmp_path / "prd.md").write_text("# Plain\n")
    (tmp_path / "broken.pdf").write_bytes(b"%PDF-1.4 not really")
    assert parser._read_prd(str(tmp_path / "prd.pdf")) == "Invoices must export to CSV"
    assert parser._read_prd(str(tmp_path / "prd.md")) == "# Plain\n"
    assert parser._read_prd(str(tmp_path / "broken.pdf")) == ""


async def test_exports_are_saved_into_downloads(client: AsyncClient, auth_headers: dict, tmp_path: Path,
                                               monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(downloads, "downloads_dir", lambda: tmp_path / "Downloads")
    first = (await client.post("/api/downloads/knowledge", headers=auth_headers)).json()
    second = (await client.post("/api/downloads/knowledge", headers=auth_headers)).json()
    assert (first["name"], second["name"]) == ("KNOWLEDGE.md", "KNOWLEDGE (2).md")
    assert Path(first["path"]).parent == (tmp_path / "Downloads").resolve() and Path(second["path"]).is_file()

    vault = (await client.post("/api/downloads/vault", headers=auth_headers)).json()
    assert vault["name"].endswith(".zip") and Path(vault["path"]).read_bytes()[:2] == b"PK"

    assert (await client.post("/api/downloads/reveal", json={"name": "../../etc/passwd"}, headers=auth_headers)).status_code == 400
    assert (await client.post("/api/downloads/reveal", json={"name": "gone.md"}, headers=auth_headers)).status_code == 404
    with pytest.raises(ValueError):
        downloads.save("../outside.md", b"x")


def test_only_plain_file_types_are_opened(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    commands: list[list[str]] = []
    monkeypatch.setattr(downloads.sys, "platform", "darwin")
    monkeypatch.setattr(downloads.subprocess, "Popen", lambda command: commands.append(command))
    assert downloads.open_file(tmp_path / "report.md") == "opened"
    assert downloads.open_file(tmp_path / "run.command") == "shown"  # shown in its folder, never run
    assert commands == [["open", str(tmp_path / "report.md")], ["open", "-R", str(tmp_path / "run.command")]]


async def test_window_events_wait_until_the_change_is_saved(monkeypatch: pytest.MonkeyPatch):
    sent: list[int] = []

    async def record(project_id, payload):
        sent.append(payload)
    monkeypatch.setattr(ws_manager, "_send", record)

    async def later():
        await asyncio.sleep(0.05)
        await ws_manager.broadcast("p", 3)

    async with ws_manager.held():
        await ws_manager.broadcast("p", 1)
        child = asyncio.create_task(later())  # outlives the block, like a run started by a request
        await ws_manager.broadcast("p", 2)
        assert sent == []
    assert sent == [1, 2]
    await child
    assert sent == [1, 2, 3]

    with pytest.raises(RuntimeError):
        async with ws_manager.held():
            await ws_manager.broadcast("p", 4)
            raise RuntimeError("rolled back")
    assert sent == [1, 2, 3]  # the change was not saved, so nothing is announced


async def test_a_repository_check_refuses_other_hosts_politely(client: AsyncClient, auth_headers: dict):
    row = (await client.post("/api/integrations/git", json={"provider": "github", "name": "GitHub", "access_token": "ghp_x"},
                             headers=auth_headers)).json()
    resp = await client.get(f"/api/integrations/git/{row['id']}/verify", params={"repo_url": "https://gitlab.com/a/b"},
                            headers=auth_headers)
    assert resp.status_code == 400, resp.text


async def test_oddly_shaped_agent_output_does_not_lose_the_run(client: AsyncClient, auth_headers: dict, project: dict):
    task = await _task(client, auth_headers, project["id"], "Shaped")
    _, runner = await start_runner(client, auth_headers)
    await client.post(f"/api/agent/run/{project['id']}", headers=auth_headers)
    payload = (await client.post("/api/agent/poll-next-task", headers=runner)).json()
    resp = await client.post(f"/api/agent/task-runs/{payload['task_run']['id']}/outcome", headers=runner, json={
        "outcome": "grooming_complete", "summary": "done", "verdict": 3, "documents": "see above",
        "acceptance_criteria": [{"text": "Given an invoice, when exported, then a CSV row exists", "done": False}, "", 7],
        "open_questions": [{"question": "Which delimiter?"}, "stray"], "knowledge": None,
    })
    assert resp.status_code == 200, resp.text
    stored = (await client.get(f"/api/projects/{project['id']}/tasks", headers=auth_headers)).json()[0]
    texts = [c["text"] for c in stored["acceptance_criteria"] or []]
    assert texts == ["Given an invoice, when exported, then a CSV row exists"] and task["id"] == stored["id"]


async def test_tag_names_are_compared_without_case(client: AsyncClient, auth_headers: dict):
    first = await client.post("/api/tags", json={"name": "  Billing "}, headers=auth_headers)
    assert first.status_code == 201 and first.json()["name"] == "Billing"
    again = await client.post("/api/tags", json={"name": "billing"}, headers=auth_headers)
    assert again.status_code == 409
    blank = await client.post("/api/tags", json={"name": "   "}, headers=auth_headers)
    assert blank.status_code == 422


async def test_a_task_needs_a_title(client: AsyncClient, auth_headers: dict, project: dict):
    base = f"/api/projects/{project['id']}/tasks"
    assert (await client.post(base, json={"title": "   "}, headers=auth_headers)).status_code == 422
    task = (await client.post(base, json={"title": "  Real work "}, headers=auth_headers)).json()
    assert task["title"] == "Real work"
    cleared = await client.patch(f"{base}/{task['id']}", json={"title": ""}, headers=auth_headers)
    assert cleared.status_code == 422


async def test_a_chat_message_sent_again_is_kept_once(client: AsyncClient, auth_headers: dict,
                                                      monkeypatch: pytest.MonkeyPatch):
    import services.prds as prd_service

    prd = (await client.post("/api/prds", json={"title": "Retry PRD"}, headers=auth_headers)).json()
    answers = iter([RuntimeError("engine is busy"), LLMResult(text="Done.", model="m", tokens_in=1, tokens_out=1)])
    prompts: list[str] = []

    async def fake_call_llm(provider, model, keys, prompt, max_tokens=1000, json_mode=False):
        prompts.append(prompt)
        answer = next(answers)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(prd_service, "pick_provider", lambda keys, model: "anthropic")
    monkeypatch.setattr(prd_service, "call_llm", fake_call_llm)

    url = f"/api/prds/{prd['id']}/chat"
    assert (await client.post(url, json={"message": "Shorten it"}, headers=auth_headers)).status_code == 502
    assert (await client.post(url, json={"message": "Shorten it"}, headers=auth_headers)).status_code == 200

    comments = (await client.get(f"/api/prds/{prd['id']}/comments", headers=auth_headers)).json()
    assert [c["author_type"] for c in comments] == ["human", "ai"]
    assert prompts[1].count("user: Shorten it") == 1
