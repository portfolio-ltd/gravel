"""API keys: saving, masking, and the Grok (xAI) provider."""
import json
from types import SimpleNamespace

import pytest
from httpx import AsyncClient

from config import settings
from services import llm
from services.token_usage import estimate_cost
from services.users import get_plain_keys, save_api_keys

GROK_KEY = "xai-0123456789abcdefghijklmnopqrstuv"
OPENAI_KEY = "sk-proj-0123456789abcdefghijklmnop"


async def test_save_shows_masked_and_keeps_other_keys(client: AsyncClient, auth_headers: dict):
    resp = await client.put("/api/users/me/api-keys", json={"grok": GROK_KEY}, headers=auth_headers)
    assert resp.status_code == 204, resp.text
    shown = (await client.get("/api/users/me/api-keys", headers=auth_headers)).json()
    assert shown["grok"].endswith(GROK_KEY[-4:]) and "••••" in shown["grok"]
    assert GROK_KEY not in json.dumps(shown)
    assert shown["openai"] is None and shown["anthropic"] is None

    # The screen sends only the key that was typed in: the saved one stays
    resp = await client.put("/api/users/me/api-keys", json={"openai": f"  {OPENAI_KEY} "}, headers=auth_headers)
    assert resp.status_code == 204, resp.text
    shown = (await client.get("/api/users/me/api-keys", headers=auth_headers)).json()
    assert shown["grok"] and shown["openai"].endswith(OPENAI_KEY[-4:])


def test_save_drops_a_key_for_a_provider_that_is_gone():
    old = {"anthropic": "sk-ant-old", "groq": "gsk_old"}
    user = SimpleNamespace(api_keys_encrypted=settings.fernet.encrypt(json.dumps(old).encode()).decode())
    save_api_keys(user, SimpleNamespace(anthropic=None, openai=None, grok=GROK_KEY))
    assert get_plain_keys(user) == {"anthropic": "sk-ant-old", "grok": GROK_KEY}


def test_an_empty_value_removes_that_key_only():
    user = SimpleNamespace(api_keys_encrypted=None)
    save_api_keys(user, SimpleNamespace(anthropic="sk-ant-1", openai=OPENAI_KEY, grok=None))
    save_api_keys(user, SimpleNamespace(anthropic="", openai=None, grok=None))
    assert get_plain_keys(user) == {"openai": OPENAI_KEY}


def test_grok_provider_and_price():
    assert llm.pick_provider({"grok": GROK_KEY}, "grok-4.7") == "grok"
    assert llm.pick_provider({"anthropic": "sk-ant", "grok": GROK_KEY}, "grok-4.3") == "grok"
    assert llm.pick_provider({"grok": GROK_KEY}, "claude-sonnet-5-5") == "grok"  # the only key there is
    assert estimate_cost("grok-4.7", 1_000_000, 1_000_000) == pytest.approx(8.00)
    assert estimate_cost("grok-4.3", 1_000_000, 1_000_000) == pytest.approx(3.75)


class _FakeOpenAI:
    made: list["_FakeOpenAI"] = []

    def __init__(self, api_key=None, base_url=None):
        self.api_key, self.base_url, self.sent = api_key, base_url, {}
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))
        _FakeOpenAI.made.append(self)

    async def _create(self, **kwargs):
        self.sent = kwargs
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content='{"ok": true}'))],
            usage=SimpleNamespace(prompt_tokens=12, completion_tokens=3),
        )


async def test_grok_call_goes_to_xai(monkeypatch: pytest.MonkeyPatch):
    import openai
    monkeypatch.setattr(openai, "AsyncOpenAI", _FakeOpenAI)
    _FakeOpenAI.made.clear()

    result = await llm.call_llm("grok", "grok-4.7", {"grok": GROK_KEY}, "Say ok", max_tokens=500,
                                json_schema={"type": "object"}, system="Reply with JSON")
    grok = _FakeOpenAI.made[-1]
    assert grok.base_url == llm.GROK_BASE_URL and grok.api_key == GROK_KEY
    assert grok.sent["model"] == "grok-4.7" and grok.sent["max_completion_tokens"] == 500
    assert "max_tokens" not in grok.sent and "response_format" not in grok.sent
    assert grok.sent["messages"][0] == {"role": "system", "content": "Reply with JSON"}
    assert (result.text, result.tokens_in, result.tokens_out) == ('{"ok": true}', 12, 3)

    await llm.call_llm("openai", "gpt-5", {"openai": OPENAI_KEY}, "Say ok", max_tokens=500, json_mode=True)
    plain = _FakeOpenAI.made[-1]
    assert plain.base_url is None and plain.sent["max_completion_tokens"] == 500
    assert "max_tokens" not in plain.sent  # GPT-5 refuses it
    assert plain.sent["response_format"] == {"type": "json_object"}

    # The only saved key is OpenAI's but the default model is Claude: the call asks for an OpenAI model
    result = await llm.call_llm("openai", "claude-sonnet-5-5", {"openai": OPENAI_KEY}, "Say ok")
    assert _FakeOpenAI.made[-1].sent["model"] == "gpt-5" and result.model == "gpt-5"


def test_model_follows_the_provider_that_answers():
    assert llm.model_for("anthropic", "claude-haiku-5-5") == "claude-haiku-5-5"
    assert llm.model_for("grok", "claude-opus-5-5") == "grok-4.7"
    assert llm.model_for("anthropic", "gpt-5") == "claude-opus-5-5"
    assert llm.model_for("openai", "my-fine-tune") == "my-fine-tune"  # unknown ids go through as typed
    assert llm.model_for("runner", "gpt-5") == "gpt-5"  # the runner picks for its own CLI
