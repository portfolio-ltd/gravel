"""The built-in runner: the desktop app does the AI work on this machine itself.

When the person picks an AI CLI as their engine (Claude Code or Codex, signed in
with their own account), the API keeps one `gravel work` process alive for it
(apps/runtime; main.py calls `sync` again every half minute, which restarts a
runner that died). That process speaks the ordinary runner protocol back to
this API, so the app needs no separate sign-in or terminal. Picking an API key
stops it, and the in-process executor (services/agent.py) takes over.
"""
import asyncio
import logging
import os
import shutil
import subprocess
import sys
from pathlib import Path

from config import settings

logger = logging.getLogger(__name__)

CLI_ENGINES = {"claude-code": "claude", "codex": "codex"}
_proc: subprocess.Popen | None = None
_executor: str | None = None
_lock = asyncio.Lock()


def engine_of(preferences: dict | None) -> str:
    """claude-code | codex | key, from the person's saved choice (Home's first-run box, Settings)."""
    prefs = preferences or {}
    if prefs.get("runOn") == "machine":
        return prefs.get("executor") if prefs.get("executor") in CLI_ENGINES else "claude-code"
    return "key"


def installed() -> dict[str, bool]:
    """Which AI CLIs are on this machine's PATH."""
    return {name: shutil.which(binary) is not None for name, binary in CLI_ENGINES.items()}


def status() -> dict:
    running = _proc is not None and _proc.poll() is None
    return {"running": running, "executor": _executor if running else None, "installed": installed()}


def _runtime_path() -> str | None:
    """apps/runtime next to apps/api (source checkout and packaged app share this layout)."""
    candidate = Path(settings.RUNTIME_PATH) if settings.RUNTIME_PATH else Path(__file__).resolve().parents[2] / "runtime"
    return str(candidate) if (candidate / "gravel_runtime").is_dir() else None


def _stop() -> None:
    global _proc, _executor
    if _proc is not None and _proc.poll() is None:
        _proc.terminate()  # SIGTERM: the runner marks itself offline and exits
        try:
            _proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            _proc.kill()
    _proc, _executor = None, None


async def sync(preferences: dict | None) -> dict:
    """Make the running runner match the chosen engine. Safe to call often."""
    global _proc, _executor
    if not settings.BUILTIN_RUNNER:
        return status()
    wanted = engine_of(preferences)
    wanted = wanted if wanted in CLI_ENGINES and installed().get(wanted) else None
    async with _lock:
        running = _proc is not None and _proc.poll() is None
        if running and _executor == wanted:
            return status()
        await asyncio.to_thread(_stop)
        runtime = _runtime_path()
        if wanted and runtime:
            # The runner gets the connection and nothing else of the API's own settings
            # (it strips GRAVEL_* again before it starts an AI CLI: executor.cli_env)
            own = set(type(settings).model_fields)
            env = {k: v for k, v in os.environ.items() if k not in own}
            env.update(GRAVEL_SERVER=settings.SELF_URL, GRAVEL_TOKEN=settings.LOCAL_TOKEN,
                       PYTHONPATH=os.pathsep.join(filter(None, [runtime, os.environ.get("PYTHONPATH")])))
            log = open(settings.data_dir / "runner.log", "ab")
            _proc = subprocess.Popen(
                [sys.executable, "-m", "gravel_runtime.cli", "work", "--executor", wanted, "--name", "This computer",
                 "--workdir", str(settings.data_dir / "work")],
                env=env, stdout=log, stderr=subprocess.STDOUT, cwd=str(settings.data_dir),
            )
            _executor = wanted
            logger.info("built-in runner started (%s, pid %s)", wanted, _proc.pid)
    return status()


async def shutdown() -> None:
    await asyncio.to_thread(_stop)
