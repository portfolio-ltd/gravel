"""Answer options on open questions, and timestamps that say they are UTC."""
import json
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient

from services.llm import LLMResult


async def _task(client: AsyncClient, headers: dict, project: dict) -> dict:
    resp = await client.post(f"/api/projects/{project['id']}/tasks", json={
        "title": "Meeting notes", "description": "Record, transcribe and summarise meetings.",
    }, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_clean_options_keeps_short_distinct_answers():
    from services.sdlc import MAX_OPTION_LENGTH, MAX_QUESTION_OPTIONS, clean_options

    assert clean_options(["  On-device   only ", "Cloud", "cloud", "", 7, "A mix"]) == ["On-device only", "Cloud", "A mix"]
    # One answer is not a choice, and neither is something that is not a list
    assert clean_options(["Only one"]) is None
    assert clean_options("On-device or cloud") is None
    assert clean_options(None) is None
    many = clean_options([f"Option {i}" for i in range(20)])
    assert many is not None and len(many) == MAX_QUESTION_OPTIONS
    long = clean_options(["x" * 500, "short"])
    assert long is not None and len(long[0]) == MAX_OPTION_LENGTH


def test_parse_options_reads_json_inside_prose():
    from services.sdlc import parse_options

    assert parse_options('Here you go:\n```json\n{"options": ["Yes", "No"]}\n```') == ["Yes", "No"]
    assert parse_options('{"options": []}') is None
    assert parse_options("I cannot tell.") is None
    assert parse_options('{"options": "Yes"}') is None


async def test_question_carries_options(client: AsyncClient, auth_headers: dict, project: dict):
    task = await _task(client, auth_headers, project)
    resp = await client.post(f"/api/tasks/{task['id']}/questions", json={
        "question": "Where is audio processed?", "owner": "Tech lead",
        "options": ["On-device only", "Cloud", "Cloud"],
    }, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    question = resp.json()
    assert question["options"] == ["On-device only", "Cloud"]

    # A question without options answers with an empty list, never null
    plain = (await client.post(f"/api/tasks/{task['id']}/questions",
                               json={"question": "Who signs this off?"}, headers=auth_headers)).json()
    assert plain["options"] == []

    resp = await client.patch(f"/api/questions/{question['id']}",
                              json={"options": ["On-device only", "Cloud", "A mix"]}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["options"] == ["On-device only", "Cloud", "A mix"]

    # Picking an option is an ordinary answer: the text is saved and the question closes
    resp = await client.patch(f"/api/questions/{question['id']}", json={"answer": "A mix"}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert (resp.json()["status"], resp.json()["answer"]) == ("answered", "A mix")

    listed = (await client.get(f"/api/tasks/{task['id']}/questions", headers=auth_headers)).json()
    assert {q["question"]: q["options"] for q in listed} == {
        "Where is audio processed?": ["On-device only", "Cloud", "A mix"], "Who signs this off?": [],
    }


async def test_stage_results_store_options(client: AsyncClient, auth_headers: dict, project: dict):
    from db.session import AsyncSessionLocal
    from models.project import Project
    from models.task import Task
    from services import sdlc

    task = await _task(client, auth_headers, project)
    first = sdlc.StageArtifacts.from_payload({"open_questions": [
        {"question": "Where is audio processed?", "owner": "Tech lead", "options": ["On-device only", "Cloud"]},
        {"question": "Which languages ship in v1?", "owner": "Product owner"},
    ]})
    # Asked again by a later stage: no duplicate, but the options it brings fill the gap
    second = sdlc.StageArtifacts.from_payload({"open_questions": [
        {"question": "Which languages ship in v1?", "owner": "Product owner", "options": ["English", "English and Hindi"]},
        {"question": "Where is audio processed?", "owner": "Tech lead", "options": ["Something", "Else"]},
    ]})
    async with AsyncSessionLocal() as db:
        row, proj = await db.get(Task, task["id"]), await db.get(Project, project["id"])
        await sdlc.apply_artifacts(db, row, proj, first)
        await db.commit()
        await sdlc.apply_artifacts(db, row, proj, second)
        await db.commit()

    listed = (await client.get(f"/api/tasks/{task['id']}/questions", headers=auth_headers)).json()
    assert {q["question"]: q["options"] for q in listed} == {
        "Where is audio processed?": ["On-device only", "Cloud"],
        "Which languages ship in v1?": ["English", "English and Hindi"],
    }

    async with AsyncSessionLocal() as db:
        bundle = await sdlc.bundle_files(db, await db.get(Task, task["id"]), await db.get(Project, project["id"]))
    assert "  - Options: On-device only | Cloud" in bundle["QUESTIONS.md"]
    assert "options" in bundle["OUTPUT_CONTRACT.md"]


async def test_suggest_options(client: AsyncClient, auth_headers: dict, project: dict, monkeypatch: pytest.MonkeyPatch):
    import services.llm as llm
    from services import runners

    task = await _task(client, auth_headers, project)
    question = (await client.post(f"/api/tasks/{task['id']}/questions", json={
        "question": "Should audio be processed on-device only, in the cloud, or a mix?",
    }, headers=auth_headers)).json()

    # No AI engine chosen: a reason, not a guess
    async def no_keys(db, user):
        return {}
    monkeypatch.setattr(runners, "llm_keys", no_keys)
    resp = await client.post(f"/api/questions/{question['id']}/options", headers=auth_headers)
    assert resp.status_code == 400
    assert "AI engine" in resp.json()["detail"]

    prompts: list[str] = []
    replies = ['{"options": []}', json.dumps({"options": ["On-device only", "Cloud", "A mix"]})]

    async def some_keys(db, user):
        return {"anthropic": "test-key"}

    async def fake_call_llm(provider, model, keys, prompt, **kwargs):
        prompts.append(prompt)
        return LLMResult(text=replies.pop(0), model=model, tokens_in=200, tokens_out=20)

    monkeypatch.setattr(runners, "llm_keys", some_keys)
    monkeypatch.setattr(llm, "call_llm", fake_call_llm)

    # Nothing to choose between: the question is left as it was
    resp = await client.post(f"/api/questions/{question['id']}/options", headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["options"] == []

    resp = await client.post(f"/api/questions/{question['id']}/options", headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["options"] == ["On-device only", "Cloud", "A mix"]
    assert "on-device only, in the cloud, or a mix" in prompts[-1]
    assert "Meeting notes" in prompts[-1]

    # Answered questions are settled
    await client.patch(f"/api/questions/{question['id']}", json={"answer": "Cloud"}, headers=auth_headers)
    resp = await client.post(f"/api/questions/{question['id']}/options", headers=auth_headers)
    assert resp.status_code == 400


async def test_timestamps_read_back_as_utc(client: AsyncClient, auth_headers: dict, project: dict):
    """SQLite stores no time zone. Read back naive, a timestamp reaches the UI without one and a
    browser east of UTC shows a question raised just now as raised hours ago."""
    task = await _task(client, auth_headers, project)
    await client.post(f"/api/tasks/{task['id']}/questions", json={"question": "Who signs this off?"},
                      headers=auth_headers)
    # A second request, so the value comes from the database and not from the object just created
    listed = (await client.get(f"/api/tasks/{task['id']}/questions", headers=auth_headers)).json()
    stamp = listed[0]["created_at"]
    assert stamp.endswith("Z") or stamp.endswith("+00:00"), stamp
    created = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    assert abs(datetime.now(timezone.utc) - created) < timedelta(minutes=1)
