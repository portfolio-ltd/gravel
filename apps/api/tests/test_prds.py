import json

import pytest
from httpx import AsyncClient

from services.llm import LLMResult


async def _prd(client: AsyncClient, headers: dict, title: str = "Payments PRD") -> dict:
    resp = await client.post("/api/prds", json={
        "title": title, "summary": "Add payments", "body_markdown": "# Payments\n\nSupport cards.",
    }, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_prd_crud_and_status_filter(client: AsyncClient, auth_headers: dict):
    prd = await _prd(client, auth_headers)
    assert prd["status"] == "draft"

    resp = await client.patch(f"/api/prds/{prd['id']}", json={"status": "in_review"}, headers=auth_headers)
    assert resp.json()["status"] == "in_review"

    assert len((await client.get("/api/prds?status=in_review", headers=auth_headers)).json()) == 1
    assert (await client.get("/api/prds?status=draft", headers=auth_headers)).json() == []

    resp = await client.post(f"/api/prds/{prd['id']}/comments", json={"body": "Looks good"}, headers=auth_headers)
    assert resp.status_code == 201
    listing = (await client.get("/api/prds", headers=auth_headers)).json()
    assert listing[0]["comment_count"] == 1


async def test_prd_chat_with_mocked_llm(client: AsyncClient, auth_headers: dict, monkeypatch: pytest.MonkeyPatch):
    prd = await _prd(client, auth_headers, title="Chat PRD")

    async def fake_call_llm(provider, model, keys, prompt, max_tokens=1000, json_mode=False):
        return LLMResult(
            text=json.dumps({"reply": "I tightened the scope.", "updated_body": "# Payments v2\n\nCards only."}),
            model=model, tokens_in=1200, tokens_out=300,
        )

    import services.prds as prd_service
    monkeypatch.setattr(prd_service, "pick_provider", lambda keys, model: "anthropic")
    monkeypatch.setattr(prd_service, "call_llm", fake_call_llm)

    resp = await client.post(f"/api/prds/{prd['id']}/chat",
                             json={"message": "Trim the scope to cards"}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["reply"] == "I tightened the scope."
    assert body["updated_body"].startswith("# Payments v2")
    assert body["tokens_in"] == 1200

    # Both sides of the exchange persisted
    comments = (await client.get(f"/api/prds/{prd['id']}/comments", headers=auth_headers)).json()
    assert [c["author_type"] for c in comments] == ["human", "ai"]

    # Usage recorded against the PRD
    summary = (await client.get(f"/api/prds/{prd['id']}/token-summary", headers=auth_headers)).json()
    assert summary["calls"] == 1 and summary["tokens_in"] == 1200


async def test_prd_chat_without_key_400(client: AsyncClient, auth_headers: dict):
    prd = await _prd(client, auth_headers, title="No-key PRD")
    resp = await client.post(f"/api/prds/{prd['id']}/chat", json={"message": "hi"}, headers=auth_headers)
    assert resp.status_code == 400
    assert "AI engine" in resp.json()["detail"]


async def test_prd_chat_malformed_output_falls_back(client: AsyncClient, auth_headers: dict, monkeypatch: pytest.MonkeyPatch):
    prd = await _prd(client, auth_headers, title="Fallback PRD")

    async def fake_call_llm(provider, model, keys, prompt, max_tokens=1000, json_mode=False):
        return LLMResult(text="Sure, here are my thoughts without JSON.", model=model, tokens_in=10, tokens_out=10)

    import services.prds as prd_service
    monkeypatch.setattr(prd_service, "pick_provider", lambda keys, model: "anthropic")
    monkeypatch.setattr(prd_service, "call_llm", fake_call_llm)

    resp = await client.post(f"/api/prds/{prd['id']}/chat", json={"message": "hi"}, headers=auth_headers)
    body = resp.json()
    assert body["reply"] == "Sure, here are my thoughts without JSON."
    assert body["updated_body"] is None


async def test_prd_convert(client: AsyncClient, auth_headers: dict):
    prd = await _prd(client, auth_headers, title="Convert PRD")
    p1 = (await client.post("/api/projects", json={"name": "Conv A"}, headers=auth_headers)).json()
    p2 = (await client.post("/api/projects", json={"name": "Conv B"}, headers=auth_headers)).json()

    resp = await client.post(f"/api/prds/{prd['id']}/convert", json={
        "project_ids": [p1["id"], p2["id"]],
        "tasks": [
            {"ref": 1, "title": "Card form", "description": "A form that takes a card.", "priority": "high",
             "type": "feature", "acceptance_criteria": ["Given a card, when it is saved, then it is masked"]},
            {"ref": 2, "title": "Charge endpoint", "description": "Charge a saved card.", "priority": "odd",
             "depends_on": [1, 3, 9]},
            # ref 3 was not kept, so "Charge endpoint" does not wait for it
            {"title": "Receipts"},
        ],
    }, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["created_count"] == 6

    tasks = (await client.get(f"/api/projects/{p1['id']}/tasks", headers=auth_headers)).json()
    form, charge, receipts = sorted(tasks, key=lambda t: t["position"])
    assert (form["title"], form["priority"]) == ("Card form", "high")
    assert form["description"] == "A form that takes a card.\n\nFrom PRD: Convert PRD"
    assert [c["text"] for c in form["acceptance_criteria"]] == ["Given a card, when it is saved, then it is masked"]
    assert charge["priority"] == "medium" and charge["depends_on"] == [form["id"]]
    # A title typed by hand gets the whole PRD to work from
    assert "## Requirements" in receipts["description"] and receipts["depends_on"] == []

    assert (await client.get(f"/api/prds/{prd['id']}", headers=auth_headers)).json()["status"] == "converted"


async def test_prd_split_with_mocked_parser(client: AsyncClient, auth_headers: dict, monkeypatch: pytest.MonkeyPatch):
    prd = await _prd(client, auth_headers, title="Split PRD")

    async def fake_parse(text, model, keys):
        from services.llm import LLMResult
        return [{"title": "Task A", "priority": "HIGH", "acceptance_criteria": ["One", " "]},
                {"title": "Task B", "type": "nonsense", "depends_on": [1, 2, "x", 7]}], \
            LLMResult(text="[]", model="claude-haiku-5-5", tokens_in=10, tokens_out=5)

    import services.parser as parser
    monkeypatch.setattr(parser, "parse_prd_text", fake_parse)

    resp = await client.post(f"/api/prds/{prd['id']}/split", headers=auth_headers)
    assert resp.status_code == 200
    assert resp.json()["tasks"] == [
        {"ref": 1, "title": "Task A", "description": "", "priority": "high", "type": "feature",
         "acceptance_criteria": ["One"], "depends_on": []},
        {"ref": 2, "title": "Task B", "description": "", "priority": "medium", "type": "feature",
         "acceptance_criteria": [], "depends_on": [1]},
    ]


async def test_a_prd_file_becomes_a_prd(client: AsyncClient, auth_headers: dict):
    resp = await client.post("/api/prds/import", headers=auth_headers,
                             files={"file": ("invoice-export_v2.md", b"# Export\n\nInvoices export to CSV.\n", "text/markdown")})
    assert resp.status_code == 201, resp.text
    prd = resp.json()
    assert prd["title"] == "invoice export v2" and "Invoices export to CSV." in prd["body_markdown"]

    empty = await client.post("/api/prds/import", headers=auth_headers, files={"file": ("empty.txt", b"  ", "text/plain")})
    assert empty.status_code == 422
    wrong = await client.post("/api/prds/import", headers=auth_headers, files={"file": ("photo.png", b"x", "image/png")})
    assert wrong.status_code == 415
