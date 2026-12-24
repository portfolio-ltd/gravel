"""Shared LLM client: one call path for the agent executor, the PRD parser,
and PRD chat — every call returns its token usage for the ledger."""
import logging
from dataclasses import dataclass

from config import settings
from services.model_catalog import MODEL_CATALOG

logger = logging.getLogger(__name__)

# xAI serves Grok through an OpenAI-compatible API (key in XAI_API_KEY style, made at console.x.ai)
GROK_BASE_URL = "https://api.grok.com/v1"

# Current-generation Claude models: accept output_config (effort + JSON schema).
_CURRENT_CLAUDE = (
    "claude-fable-5", "claude-mythos-5", "claude-opus-5", "claude-sonnet-5", "claude-haiku-5",
    "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-sonnet-4-6",
)
# Models whose safety classifiers can decline; opt into server-side fallback
# so a declined request is re-run on Anthropic's recommended model instead.
_FALLBACK_CLAUDE = ("claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5")
_FALLBACK_BETA = "server-side-fallback-2026-07-01"


@dataclass
class LLMResult:
    text: str
    model: str
    tokens_in: int = 0
    tokens_out: int = 0


class LLMRefusal(RuntimeError):
    """The model declined the request (stop_reason == "refusal")."""


def resolve_model(stage=None, engineer=None, project=None) -> str:
    """The model a run uses: stage → engineer → project → DEFAULT_MODEL.

    The single home of this precedence — the in-process executor, the
    runtime poll payload and the task bundle all ask here. Every level is
    optional; a blank value inherits from the next one.
    """
    for candidate in (
        getattr(stage, "model", None),
        getattr(engineer, "model_name", None),
        getattr(project, "default_model", None),
    ):
        if candidate and candidate.strip():
            return candidate.strip()
    return settings.DEFAULT_MODEL


def provider_for_model(model: str) -> str | None:
    """Provider that serves a model id: the catalog entry, else the id prefix."""
    entry = next((m for m in MODEL_CATALOG if m["id"] == model), None)
    if entry:
        return entry["provider"]
    for prefix, provider in (("claude", "anthropic"), ("gpt", "openai"), ("grok", "grok")):
        if model.startswith(prefix):
            return provider
    return None


def pick_provider(keys: dict, model: str) -> str | None:
    """Provider for the requested model, falling back to any configured key."""
    if model.startswith("claude") and keys.get("anthropic"):
        return "anthropic"
    if model.startswith("gpt") and keys.get("openai"):
        return "openai"
    if model.startswith("grok") and keys.get("grok"):
        return "grok"
    # No key for this model's provider, but the user's own runner is online
    # (services/runners.py llm_keys): it answers with the AI CLI it's signed in to
    if keys.get("runner"):
        return "runner"
    for provider in ("anthropic", "openai", "grok"):
        if keys.get(provider):
            return provider
    return None


def model_for(provider: str, model: str) -> str:
    """The model to ask this provider for.

    pick_provider falls back to whichever key is saved, so the requested model
    can belong to another provider (a Claude default with only an OpenAI key).
    That provider's first catalog model is used then; a model id nobody
    recognises is passed through as typed.
    """
    home = provider_for_model(model)
    if provider == "runner" or home is None or home == provider:
        return model
    return next((m["id"] for m in MODEL_CATALOG if m["provider"] == provider), model)


def _is_current_claude(model: str) -> bool:
    return model.startswith(_CURRENT_CLAUDE)


async def call_llm(
    provider: str,
    model: str,
    keys: dict,
    prompt: str,
    max_tokens: int = 4000,
    json_mode: bool = False,
    json_schema: dict | None = None,
    effort: str | None = None,
    system: str | None = None,
) -> LLMResult:
    """One user-turn completion.

    json_schema constrains the reply on providers that support it (current
    Claude models via output_config.format); callers must still parse
    defensively because older models only get the prompt instruction.
    """
    model = model_for(provider, model)
    if provider == "anthropic":
        return await _call_anthropic(model, keys, prompt, max_tokens, json_schema, effort, system)
    if provider == "runner":
        return await _call_runner(model, keys, prompt, max_tokens, json_schema, system)

    from openai import AsyncOpenAI
    grok = provider == "grok"
    client = AsyncOpenAI(api_key=keys[provider], base_url=GROK_BASE_URL if grok else None)
    messages = [{"role": "system", "content": system}] if system else []
    messages.append({"role": "user", "content": prompt})
    # max_completion_tokens on both: OpenAI and xAI deprecated max_tokens, and
    # OpenAI's reasoning models (GPT-5) refuse it.
    kwargs: dict = {"model": model, "messages": messages, "max_completion_tokens": max_tokens}
    # xAI's reference does not list the json_object reply format: the prompt asks
    # for JSON and callers parse defensively, as for any older model.
    if not grok and (json_mode or json_schema):
        kwargs["response_format"] = {"type": "json_object"}
    resp = await client.chat.completions.create(**kwargs)
    usage = getattr(resp, "usage", None)
    return LLMResult(
        text=resp.choices[0].message.content or "",
        model=model,
        tokens_in=getattr(usage, "prompt_tokens", 0) or 0,
        tokens_out=getattr(usage, "completion_tokens", 0) or 0,
    )


async def _call_runner(model: str, keys: dict, prompt: str, max_tokens: int,
                       json_schema: dict | None, system: str | None) -> LLMResult:
    from services.runners import run_job
    job = await run_job(keys["runner"], model=model, prompt=prompt, system=system,
                        json_schema=json_schema, max_tokens=max_tokens)
    if job.status != "done":
        raise RuntimeError(f"Your local runner could not answer: {job.error or 'no result'}")
    # Prefixed so the usage ledger shows the runner did it; cost is still shown at API prices (token_usage.py)
    return LLMResult(text=job.result_text or "", model=f"runner/{model}",
                     tokens_in=job.tokens_in or 0, tokens_out=job.tokens_out or 0)


async def _call_anthropic(
    model: str, keys: dict, prompt: str, max_tokens: int,
    json_schema: dict | None, effort: str | None, system: str | None,
) -> LLMResult:
    import anthropic

    client = anthropic.AsyncAnthropic(api_key=keys["anthropic"])
    kwargs: dict = {
        "model": model,
        "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": prompt}],
    }
    if system:
        kwargs["system"] = system
    if _is_current_claude(model):
        output_config: dict = {}
        if effort:
            output_config["effort"] = effort
        if json_schema:
            output_config["format"] = {"type": "json_schema", "schema": json_schema}
        if output_config:
            kwargs["output_config"] = output_config

    if model.startswith(_FALLBACK_CLAUDE):
        msg = await client.beta.messages.create(betas=[_FALLBACK_BETA], fallbacks="default", **kwargs)
    else:
        msg = await client.messages.create(**kwargs)

    if msg.stop_reason == "refusal":
        details = getattr(msg, "stop_details", None)
        category = getattr(details, "category", None) if details else None
        raise LLMRefusal(f"The model declined this request{f' ({category})' if category else ''}.")

    # Content may open with thinking blocks — only text blocks are the answer.
    text = "".join(block.text for block in msg.content if block.type == "text")
    usage = getattr(msg, "usage", None)
    return LLMResult(
        text=text,
        model=model,
        tokens_in=getattr(usage, "input_tokens", 0) or 0,
        tokens_out=getattr(usage, "output_tokens", 0) or 0,
    )
