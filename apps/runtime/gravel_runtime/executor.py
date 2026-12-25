"""Task execution with the AI CLI on this machine: Claude Code or Codex.

Both end in the same result dict (see .gravel/OUTPUT_CONTRACT.md):
outcome_type, summary, blocking_reason, plus optional structured stage
results — documents, acceptance criteria, questions, knowledge, verdict.
"""
import json
import os
import re
import shlex
import subprocess
from pathlib import Path

from .config import config

ALLOWED_OUTCOMES = {"completed", "needs_human_input", "blocked", "failed"}
STRUCTURED_FIELDS = ("verdict", "documents", "acceptance_criteria", "open_questions",
                     "resolved_questions", "knowledge")
DOC_KINDS = {"analysis", "spec", "plan", "scenarios", "review", "verification", "notes"}

SYSTEM_INSTRUCTIONS = """You are an autonomous software engineer working on the task described in .gravel/.

Read .gravel/TASK.md, .gravel/STAGE_INSTRUCTIONS.md, .gravel/COMMENTS.md, .gravel/PROJECT_CONTEXT.md,
.gravel/QUESTIONS.md and .gravel/KNOWLEDGE.md, plus .gravel/CODE_MAP.md (a map of the repository),
.gravel/LINKS.md (designs, tickets and external specs), .gravel/SUBAGENTS.md (subagents you can delegate to)
and .gravel/HARNESS.md (the limits this run works under) when present, and any earlier stage documents
under .gravel/docs/. Then do the work STAGE_INSTRUCTIONS.md describes. Decide what you can and record each choice
that was yours as an assumption; STAGE_INSTRUCTIONS.md says when a question to the person is worth asking, and
a question QUESTIONS.md already answers is never asked again. When you do ask and it is a choice between
alternatives, give the question two to four short answer options (see OUTPUT_CONTRACT.md).

Report your result exactly as .gravel/OUTPUT_CONTRACT.md describes: write .gravel/output/result.json
and end your final message with the same JSON object. Never commit files under .gravel/.
"""

_JSON_RE = re.compile(r"\{.*\}", re.DOTALL)


_OWN_PATH = Path(__file__).resolve().parent.parent


def cli_env(**extra: str) -> dict:
    """The environment an AI CLI runs in: yours, without Gravel's own entries.

    The agent must not be handed the token that approves its gates (GRAVEL_*),
    and the task's code must not import from, or cache through, the Python that
    runs this runner.
    """
    env = {k: v for k, v in os.environ.items()
           if not k.startswith("GRAVEL_") and k not in ("PYTHONPYCACHEPREFIX", "PYTHONUNBUFFERED", "PYTHONHOME")}
    paths = [p for p in env.pop("PYTHONPATH", "").split(os.pathsep) if p and Path(p).resolve() != _OWN_PATH]
    if paths:
        env["PYTHONPATH"] = os.pathsep.join(paths)
    return {**env, **extra}


def select_model(payload: dict) -> tuple[str, str, str | None]:
    """(provider, model, note) for a claimed run.

    Gravel resolves the run's model (the stage's, otherwise the project's)
    and sends it with the poll. A runner drives one AI CLI (Claude Code or
    Codex), so a model from another provider falls back to the runner's own
    model, whatever API keys the shell exports; the note explains why.
    """
    model = payload.get("model") or config.model_name
    provider = payload.get("model_provider") or config.model_provider
    if provider != config.model_provider:
        return config.model_provider, config.model_name, (
            f"This runner's AI CLI does not serve {provider} models — using "
            f"{config.model_name or 'its default model'} instead of {model}."
        )
    return provider, model, None


def _parse(text: str) -> dict | None:
    match = _JSON_RE.search(text or "")
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    # Accept both the current contract ("outcome") and the legacy key
    outcome = data.get("outcome_type") or data.get("outcome")
    if outcome not in ALLOWED_OUTCOMES:
        return None
    data["outcome_type"] = outcome
    return data


def _failed(summary: str, detail: str = "") -> dict:
    return {"outcome_type": "failed", "summary": summary, "blocking_reason": detail[-1000:]}


def collect_outputs(workspace: Path, result: dict) -> dict:
    """Merge .gravel/output/ files into the result (files win over inline JSON)."""
    out_dir = workspace / ".gravel" / "output"
    if not out_dir.is_dir():
        return result
    file_result = _parse((out_dir / "result.json").read_text()) if (out_dir / "result.json").exists() else None
    if file_result:
        result = {**result, **file_result}
    documents = [d for d in result.get("documents") or [] if isinstance(d, dict)]
    for path in sorted(out_dir.iterdir()):
        kind = path.stem.lower()
        if path.suffix in (".md", ".feature") and kind in DOC_KINDS:
            documents = [d for d in documents if d.get("kind") != kind]
            documents.append({"kind": kind, "title": kind.title(), "body": path.read_text()})
    if documents:
        result["documents"] = documents
    return result


def read_harness(workspace: Path) -> dict:
    """Executor settings from the bundle's harness (.gravel/harness.json), or {} when absent."""
    path = workspace / ".gravel" / "harness.json"
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def claude_graph_args(workspace: Path) -> list[str]:
    """Subagents (--agents), the test-gate Stop hook (--settings) and the harness's limits from the bundle."""
    base = workspace / ".gravel" / "claude"
    args: list[str] = []
    agents = base / "agents.json"
    if config.claude_subagents and agents.exists():
        args += ["--agents", agents.read_text()]
    settings = base / "settings.json"
    if config.claude_test_gate and settings.exists():
        args += ["--settings", str(settings)]
    harness = read_harness(workspace)
    # The harness's turn limit applies when the runtime itself sets none; the
    # runtime's own limit, when set, is the ceiling
    turns = int(harness.get("max_turns") or 0)
    if turns > 0 and (config.claude_max_turns <= 0 or turns < config.claude_max_turns):
        args += ["--max-turns", str(turns)]
    allowed = [str(t) for t in harness.get("allowed_tools") or [] if str(t).strip()]
    disallowed = [str(t) for t in harness.get("disallowed_tools") or [] if str(t).strip()]
    if allowed:
        args += ["--allowedTools", ",".join(allowed)]
    if disallowed:
        args += ["--disallowedTools", ",".join(disallowed)]
    return args


def run_claude_code(workspace: Path, provider: str, model: str) -> dict:
    if provider != "anthropic":
        return _failed(f"Claude Code needs an Anthropic model, not provider '{provider}'.")
    cmd = [
        config.claude_command, "-p", SYSTEM_INSTRUCTIONS,
        "--output-format", "json",
        "--model", model,
        "--dangerously-skip-permissions",
    ]
    graph_args = claude_graph_args(workspace)
    if config.claude_max_turns > 0 and "--max-turns" not in graph_args:
        cmd += ["--max-turns", str(config.claude_max_turns)]
    cmd += graph_args
    try:
        result = subprocess.run(cmd, cwd=str(workspace), capture_output=True, text=True, timeout=3600, env=cli_env())
    except subprocess.TimeoutExpired:
        return _failed("Claude Code timed out after 60 minutes.")
    except FileNotFoundError:
        return _failed(f"Claude Code binary '{config.claude_command}' was not found on this computer. Install Claude Code, or choose another engine under Settings → AI engine.")
    # --output-format json wraps the final message in a result envelope with usage
    try:
        envelope = json.loads(result.stdout)
    except json.JSONDecodeError:
        envelope = None
    if not isinstance(envelope, dict):
        envelope = {"result": result.stdout}
    text = envelope.get("result") or ""
    if result.returncode != 0 or envelope.get("is_error"):
        return _failed(f"Claude Code exited {result.returncode}", result.stderr or text or result.stdout or "")
    parsed = _parse(text)
    if parsed is None and not (workspace / ".gravel" / "output" / "result.json").exists():
        return _failed("Executor produced no parseable result.", text or "no output")
    outcome = collect_outputs(workspace, parsed or {"outcome_type": "failed", "summary": ""})
    usage = envelope.get("usage") or {}
    tokens_in = sum(usage.get(key) or 0 for key in
                    ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
    outcome.setdefault("tokens_in", tokens_in)
    outcome.setdefault("tokens_out", usage.get("output_tokens") or 0)
    # Claude Code prices the run itself, cached tokens included; Gravel shows that figure
    cost = envelope.get("total_cost_usd", envelope.get("cost_usd"))
    if isinstance(cost, (int, float)) and not isinstance(cost, bool) and cost >= 0:
        outcome.setdefault("cost_usd", float(cost))
    return outcome


def run_codex(workspace: Path, provider: str, model: str) -> dict:
    """OpenAI's Codex CLI (`codex exec`), signed in with an API key or a ChatGPT account."""
    last_message = workspace / ".gravel" / "output" / "last_message.txt"
    last_message.parent.mkdir(parents=True, exist_ok=True)
    cmd = [config.codex_command, "exec", "--skip-git-repo-check", "--sandbox", config.codex_sandbox,
           "--output-last-message", str(last_message)]
    if model and provider == "openai":  # otherwise Codex uses its own default model
        cmd += ["--model", model]
    cmd += shlex.split(config.codex_args)
    cmd.append(SYSTEM_INSTRUCTIONS)
    try:
        result = subprocess.run(cmd, cwd=str(workspace), capture_output=True, text=True, timeout=3600, env=cli_env())
    except subprocess.TimeoutExpired:
        return _failed("Codex timed out after 60 minutes.")
    except FileNotFoundError:
        return _failed(f"Codex binary '{config.codex_command}' not found — install it and sign in (`codex login`).")
    text = last_message.read_text() if last_message.exists() else result.stdout
    if result.returncode != 0:
        return _failed(f"Codex exited {result.returncode}", result.stderr or text or "")
    parsed = _parse(text)
    if parsed is None and not (workspace / ".gravel" / "output" / "result.json").exists():
        return _failed("Executor produced no parseable result.", text or "no output")
    return collect_outputs(workspace, parsed or {"outcome_type": "failed", "summary": ""})


def execute(workspace: Path, provider: str | None = None, model: str | None = None) -> dict:
    provider, model = provider or config.model_provider, model or config.model_name
    if config.executor == "codex":
        return run_codex(workspace, provider, model)
    return run_claude_code(workspace, provider, model)
