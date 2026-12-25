"""
PRD parser: reads PRD text and calls LLM to extract a structured task list.
Returns (list of {title, description, priority, type, acceptance_criteria,
depends_on} dicts, LLMResult | None); depends_on holds 1-based positions.
"""
import json
import logging
import re
from pathlib import Path

from services.llm import LLMResult, call_llm, pick_provider

logger = logging.getLogger(__name__)

PARSE_PROMPT = """You are a product manager AI. Given this PRD document, extract a prioritized list of engineering tasks.

Return ONLY a valid JSON array (no markdown fences, no extra text) in this format:
[
  {{
    "title": "Short action-oriented title (max 80 chars)",
    "description": "What needs to be built/done (1-3 sentences)",
    "priority": "high|medium|low",
    "type": "feature|bug|design|infra",
    "acceptance_criteria": ["Testable Given/When/Then-style statement", "..."],
    "depends_on": [1]
  }}
]

Aim for 5–15 tasks. Prioritize by impact. Give each task 2–4 acceptance
criteria taken from the PRD; leave the list empty rather than inventing
criteria the PRD doesn't support. `depends_on` lists the 1-based positions
of tasks in this array that must be finished first; add an edge only when
the work truly cannot start without it, so independent tasks can run in
parallel. Never create a cycle.

PRD content:
---
{prd_text}
---"""


PRD_CHARS = 8000


class PRDParseError(Exception):
    """Why no task list came out of a PRD. `status` is the HTTP status to answer with."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _read_prd(file_path: str) -> str:
    """The text of an uploaded PRD: PDFs through pypdf, everything else as text."""
    path = Path(file_path)
    try:
        if path.suffix.lower() == ".pdf" or path.read_bytes()[:5] == b"%PDF-":
            from pypdf import PdfReader
            text = ""
            for page in PdfReader(str(path)).pages:
                text += (page.extract_text() or "") + "\n"
                if len(text) >= PRD_CHARS:
                    break
            return text.strip()[:PRD_CHARS]
        return path.read_text(errors="ignore")[:PRD_CHARS]
    except Exception as exc:
        logger.warning("Could not read the PRD %s: %s", path.name, exc)
        return ""


async def parse_prd(
    prd_file_path: str,
    model: str,
    keys: dict,
) -> tuple[list[dict], LLMResult]:
    """File-reading wrapper around parse_prd_text."""
    text = _read_prd(prd_file_path)
    if not text.strip():
        raise PRDParseError("Gravel found no text in that file. A scanned PDF has none: upload the text or a markdown file.")
    return await parse_prd_text(text, model, keys)


async def parse_prd_text(
    prd_text: str,
    model: str,
    keys: dict,
) -> tuple[list[dict], LLMResult]:
    """Tasks the model reads out of the PRD. Raises PRDParseError instead of making tasks up."""
    if not (prd_text or "").strip():
        raise PRDParseError("The PRD is empty.")

    provider = pick_provider(keys, model)
    if provider is None:
        raise PRDParseError("Reading a PRD needs an AI engine. Choose one under Settings → AI engine.")

    prompt = PARSE_PROMPT.format(prd_text=prd_text[:PRD_CHARS])
    try:
        result = await call_llm(provider, model, keys, prompt, max_tokens=8000)
    except Exception as exc:
        logger.warning("PRD parse failed: %s", exc)
        raise PRDParseError(f"The model call failed: {exc}", status=502) from exc
    tasks = [t for t in (_extract_json(result.text) or []) if isinstance(t, dict) and str(t.get("title") or "").strip()]
    if not tasks:
        raise PRDParseError("The model's answer held no task list. Try again, or pick another model.", status=502)
    return tasks, result


def _extract_json(text: str) -> list[dict] | None:
    # Strip markdown fences if present
    text = re.sub(r"```(?:json)?", "", text).strip()
    try:
        parsed = json.loads(text)
        if isinstance(parsed, list):
            return parsed
        # Some models wrap in {"tasks": [...]}
        if isinstance(parsed, dict):
            for v in parsed.values():
                if isinstance(v, list):
                    return v
    except Exception:
        pass
    return None
