"""
PRD reader: the text of a PRD file, and the task drafts a model reads out of a
PRD ({title, description, priority, type, acceptance_criteria, depends_on};
depends_on holds 1-based positions in the list).
"""
import json
import logging
import re
from pathlib import Path

from models.task import TaskPriority, TaskType
from services.llm import LLMResult, call_llm, pick_provider

logger = logging.getLogger(__name__)

PRIORITIES = {p.value for p in TaskPriority}
TYPES = {t.value for t in TaskType}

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


# How much of a PRD the model reads when it drafts tasks, and how much of a file is kept
PRD_CHARS = 60_000
IMPORT_CHARS = 200_000


class PRDParseError(Exception):
    """Why no task list came out of a PRD. `status` is the HTTP status to answer with."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def read_prd_bytes(filename: str, data: bytes) -> str:
    """The text of a PRD file: PDFs through pypdf, everything else as text. "" when none can be read."""
    try:
        if Path(filename or "").suffix.lower() == ".pdf" or data[:5] == b"%PDF-":
            from io import BytesIO

            from pypdf import PdfReader
            text = ""
            for page in PdfReader(BytesIO(data)).pages:
                text += (page.extract_text() or "") + "\n"
                if len(text) >= IMPORT_CHARS:
                    break
            return text.strip()[:IMPORT_CHARS]
        return data.decode("utf-8", errors="ignore").strip()[:IMPORT_CHARS]
    except Exception as exc:
        logger.warning("Could not read the PRD %s: %s", filename, exc)
        return ""


def clean_drafts(raw: list[dict]) -> list[dict]:
    """The model's task list as drafts a person can review: every field present and of the
    right kind, numbered from 1 (`ref`), with `depends_on` naming earlier or later refs."""
    drafts = []
    for i, t in enumerate(raw, start=1):
        priority = str(t.get("priority") or "medium").lower()
        kind = str(t.get("type") or "feature").lower()
        waits = []
        for ref in t.get("depends_on") or []:
            try:
                n = int(ref)
            except (TypeError, ValueError):
                continue
            if 1 <= n <= len(raw) and n != i and n not in waits:
                waits.append(n)
        criteria = t.get("acceptance_criteria")
        drafts.append({
            "ref": i,
            "title": str(t.get("title") or "").strip()[:300],
            "description": str(t.get("description") or "").strip(),
            "priority": priority if priority in PRIORITIES else "medium",
            "type": kind if kind in TYPES else "feature",
            "acceptance_criteria": [str(c).strip() for c in criteria if str(c).strip()] if isinstance(criteria, list) else [],
            "depends_on": waits,
        })
    return drafts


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
