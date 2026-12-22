"""gravel — the command line for the Gravel desktop app.

    gravel whoami
    gravel projects              your projects
    gravel tasks PROJECT_ID      a project's tasks
    gravel gates                 runs waiting for a human
    gravel approve RUN_ID [-m]   approve a gate
    gravel reject RUN_ID -m …    request changes
    gravel work                  run tasks with your own Claude Code or Codex login

It talks to the app running on this machine: the app writes where it listens
and its access token to `connection.json` in its data folder, and the CLI reads
that (or GRAVEL_SERVER / GRAVEL_TOKEN). The app starts `gravel work` itself for
the engine you pick, so you rarely run it by hand.
"""
import argparse
import json
import logging
import os
import shutil
import signal
import socket
import sys
import threading
from pathlib import Path

import httpx

DEFAULT_SERVER = "http://127.0.0.1:47810"
EXECUTORS = {"claude-code": ("claude_command", "anthropic", "claude-opus-5-5"),
             "codex": ("codex_command", "openai", ""),
             "opencode": ("opencode_command", "anthropic", "claude-opus-5-5")}

logger = logging.getLogger("gravel")

# Consecutive failed polls before a runner decides the app has gone away
MAX_UNREACHABLE_POLLS = 12


def data_dir() -> Path:
    """Where the desktop app keeps its database and connection file (same rule as apps/api/config.py)."""
    if os.environ.get("GRAVEL_DATA_DIR"):
        return Path(os.environ["GRAVEL_DATA_DIR"])
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "Gravel"
    if os.name == "nt":
        return Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming") / "Gravel"
    return Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "gravel"


def load_connection() -> dict:
    """{server, token}: from the environment, else the running app's connection file."""
    if os.environ.get("GRAVEL_SERVER"):
        return {"server": os.environ["GRAVEL_SERVER"], "token": os.environ.get("GRAVEL_TOKEN", "")}
    try:
        return json.loads((data_dir() / "connection.json").read_text())
    except (OSError, json.JSONDecodeError):
        return {}


class Api:
    def __init__(self, server: str, token: str | None = None,
                 transport: httpx.BaseTransport | None = None) -> None:
        headers = {"User-Agent": "gravel-cli"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        self.server = server.rstrip("/")
        self._client = httpx.Client(base_url=self.server, headers=headers, timeout=60, transport=transport)

    def call(self, method: str, path: str, body: dict | None = None) -> dict | list | None:
        try:
            resp = self._client.request(method, path, json=body)
        except httpx.HTTPError as exc:
            raise SystemExit(f"Can't reach {self.server}: {exc}")
        if resp.status_code == 401:
            raise SystemExit("The Gravel app refused this connection — restart the app and try again.")
        if resp.status_code >= 400:
            try:
                detail = resp.json().get("detail")
            except ValueError:
                detail = resp.text
            raise SystemExit(f"{method} {path} failed ({resp.status_code}): {detail}")
        return resp.json() if resp.content else None


def _api(args, transport=None) -> Api:
    conn = load_connection()
    if not conn.get("server"):
        raise SystemExit("Gravel isn't running — open the Gravel app first (or set GRAVEL_SERVER).")
    return Api(conn["server"], conn.get("token") or None, transport)


# ── Commands ──────────────────────────────────────────────────────────────────

def cmd_whoami(args, transport=None) -> int:
    api = _api(args, transport)
    me = api.call("GET", "/api/users/me")
    print(f"{me['name']} on {api.server}")
    return 0


def cmd_projects(args, transport=None) -> int:
    for p in _api(args, transport).call("GET", "/api/projects"):
        print(f"{p['id']}  {p['status']:<8} {p['progress']:>3}%  {p['name']}")
    return 0


def cmd_tasks(args, transport=None) -> int:
    project = _api(args, transport).call("GET", f"/api/projects/{args.project}")
    status = {t["id"]: t["status"] for t in project["tasks"]}
    for t in sorted(project["tasks"], key=lambda t: t["position"]):
        waiting = sum(1 for d in t.get("depends_on") or [] if status.get(d, "done") != "done")
        note = f"  (waiting on {waiting})" if waiting and t["status"] != "done" else ""
        print(f"{t['id']}  {t['status']:<11} {t['title']}{note}")
    return 0


def cmd_gates(args, transport=None) -> int:
    gates = _api(args, transport).call("GET", "/api/overview/attention-tasks")
    if not gates:
        print("Nothing is waiting for you.")
    for g in gates:
        print(f"{g['run_id']}  {g['project_name']} / {g['task_title']}\n    {g['outcome']}: {g['blocking_reason'] or ''}")
    return 0


def cmd_approve(args, transport=None) -> int:
    _api(args, transport).call("POST", f"/api/task-runs/{args.run}/approve", {"note": args.message})
    print("Approved.")
    return 0


def cmd_reject(args, transport=None) -> int:
    _api(args, transport).call("POST", f"/api/task-runs/{args.run}/reject", {"note": args.message, "rework": True})
    print("Changes requested — the task goes back for rework.")
    return 0


# Where each AI CLI keeps its login, so one machine can run a runner per account
ACCOUNT_DIRS = {"claude-code": "CLAUDE_CONFIG_DIR", "opencode": None, "codex": "CODEX_HOME"}


def runner_label(name: str | None, account: str | None, hostname: str) -> str:
    """The runner's name in Gravel. With --account and no --name it includes the account, so two
    runners on one machine (one per account) don't retire each other on start."""
    if name:
        return name
    return f"{hostname} ({account.strip()})" if account and account.strip() else hostname


def cmd_work(args, transport=None) -> int:
    from . import jobs, main
    from .client import GravelClient
    from .config import config

    attr, provider, default_model = EXECUTORS[args.executor]
    binary = getattr(config, attr)
    if not shutil.which(binary):
        raise SystemExit(f"'{binary}' isn't on your PATH. Install it and sign in first "
                         f"({'claude' if args.executor == 'claude-code' else args.executor} login).")
    api = _api(args, transport)
    account = args.account or os.environ.get("GRAVEL_ACCOUNT") or None
    reg = api.call("POST", "/api/runners/register", {
        "host_label": runner_label(args.name, account, socket.gethostname()), "executor": args.executor,
        "scope": "org" if args.team else "mine", "account": account,
    })
    config.api_base_url = api.server
    config.runtime_id, config.engineer_id, config.runtime_token = reg["runtime_id"], reg["engineer_id"], reg["runtime_token"]
    config.executor = args.executor
    config.model_provider, config.model_name = provider, args.model or default_model
    config.poll_interval_seconds = reg["poll_interval_seconds"]
    config.heartbeat_interval_seconds = reg["heartbeat_interval_seconds"]
    config.workspace_dir = str(Path(args.workdir).expanduser()) if args.workdir else str(
        Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "gravel" / "work")
    config.git_ssh = args.ssh or config.git_ssh
    client = GravelClient()
    who = "projects you own" if reg["scope"] == "mine" else "your whole organization"
    print(f"Runner '{reg['engineer_name']}' is online, using {args.executor} ({who}). Ctrl+C to stop.")
    if reg.get("account"):
        env = ACCOUNT_DIRS.get(args.executor)
        where = f" with {env}={os.environ[env]}" if env and os.environ.get(env) else ""
        print(f"Account '{reg['account']}'{where}: projects pinned to it run only here.")

    stop = threading.Event()

    def answer_jobs() -> None:  # keyless model calls, answered while a long run may be going on
        while not stop.wait(3):
            try:
                job = client.poll_next_job()
                if job:
                    logger.info("answering a model call (%s)", job.get("model") or "default model")
                    client.post_job_result(job["id"], jobs.run_job(job))
            except Exception as exc:
                logger.warning("job poll failed: %s", exc)

    threading.Thread(target=answer_jobs, daemon=True).start()

    def interrupt(signum, frame):  # `kill`, or the terminal closing, stops the runner like Ctrl+C
        raise KeyboardInterrupt

    for sig in (signal.SIGTERM, getattr(signal, "SIGHUP", None)):
        if sig is not None:
            signal.signal(sig, interrupt)
    done = 0
    unreachable = 0
    try:
        while not stop.is_set():
            try:
                client.engineer_heartbeat()
                payload = client.poll_next_task()
                unreachable = 0
                if payload.get("task_run"):
                    main._execute_run(client, payload)
                    done += 1
                    if args.once:
                        break
                    continue
                if args.once:
                    break
            except Exception as exc:
                if "-> 401" in str(exc):  # the runner was stopped from Gravel (or its token revoked)
                    print("This runner was stopped from Gravel.")
                    break
                # The app is gone (quit or crashed without stopping us): don't poll a dead address forever
                unreachable += 1
                if unreachable >= MAX_UNREACHABLE_POLLS:
                    print("Gravel is not answering any more; stopping the runner.")
                    break
                logger.warning("poll cycle failed: %s", exc)
            stop.wait(config.poll_interval_seconds)
    except KeyboardInterrupt:
        print("\nStopping…")
    finally:
        stop.set()
        try:
            client.stop_runner()
        except Exception as exc:
            logger.warning("could not mark the runner offline: %s", exc)
    print(f"Runner stopped after {done} run{'s' if done != 1 else ''}.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="gravel", description="Gravel from the command line.")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("whoami", help="check the connection to the app")
    sub.add_parser("projects", help="list projects")
    tasks = sub.add_parser("tasks", help="list a project's tasks")
    tasks.add_argument("project")
    sub.add_parser("gates", help="runs waiting for a human")
    approve = sub.add_parser("approve", help="approve a gated run")
    approve.add_argument("run")
    approve.add_argument("-m", "--message", help="note for the record")
    reject = sub.add_parser("reject", help="request changes on a gated run")
    reject.add_argument("run")
    reject.add_argument("-m", "--message", required=True, help="what needs to change")

    work = sub.add_parser("work", help="run tasks on this machine")
    work.add_argument("--executor", choices=sorted(EXECUTORS), default="claude-code",
                      help="the AI CLI you're signed in to (default claude-code)")
    work.add_argument("--model", help="model for the executor (default: Gravel's choice, or Codex's default)")
    work.add_argument("--name", help="how this machine shows up in Gravel (default: hostname)")
    work.add_argument("--team", action="store_true", help="take runs from the whole organization, not just your projects")
    work.add_argument("--ssh", action="store_true", help="clone GitHub repos over SSH with your own keys")
    work.add_argument("--workdir", help="where task checkouts go (default ~/.cache/gravel/work)")
    work.add_argument("--account", help="label for the AI account this CLI is signed in to (e.g. work); "
                      "projects pinned to it run only on runners with this label. Env: GRAVEL_ACCOUNT")
    work.add_argument("--once", action="store_true", help="take at most one run, then exit")
    return parser


COMMANDS = {"whoami": cmd_whoami, "projects": cmd_projects,
            "tasks": cmd_tasks, "gates": cmd_gates, "approve": cmd_approve, "reject": cmd_reject, "work": cmd_work}


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # one line per request drowns the run log
    args = build_parser().parse_args(argv)
    return COMMANDS[args.command](args)


if __name__ == "__main__":
    sys.exit(main())
