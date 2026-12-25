"""A project whose code is a folder on this computer instead of a GitHub repository.

The folder has to be a Git repository with at least one commit. Gravel reads it
to build the code map, and a run works in its own clone on a task branch and
pushes that branch back into the folder, so the working copy is never touched
and nothing leaves the computer.
"""
import os
import re
import subprocess

from services import backup
from services.github import normalize_repo

_WINDOWS_PATH = re.compile(r"^[A-Za-z]:[\\/]")
_GIT_ENV = {"GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0"}


def is_local(repo: str | None) -> bool:
    """True for a folder path ("/Users/you/code/app", "~/code/app", "C:\\code\\app"), false for a GitHub address."""
    value = (repo or "").strip()
    return value.startswith(("/", "~")) or bool(_WINDOWS_PATH.match(value))


def resolve_folder(chosen: str) -> str:
    """The existing folder a typed path names, with `~`, `..` and links resolved.

    Raises ValueError with a plain reason. The path comes from a request, so it
    is only accepted inside the home folder or on an external drive (the same
    rule as the backup folder).
    """
    typed = os.path.expanduser((chosen or "").strip())
    if not os.path.isabs(typed):
        raise ValueError("Use the folder's full path, for example /Users/you/code/my-app")
    # Resolved first, then compared: a check on the typed text would let `..` or a link walk out
    resolved = os.path.join(os.path.realpath(typed), "")
    if not resolved.startswith(backup.allowed_roots()):
        raise ValueError("Choose a folder inside your home folder or on an external drive")
    if not os.path.isdir(resolved):
        raise ValueError("That folder does not exist")
    return resolved.rstrip(os.sep) or os.sep


def _git(folder: str, *args: str, timeout: int = 30) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(
            ["git", "-C", folder, *args], capture_output=True, encoding="utf-8", errors="replace",
            timeout=timeout, env={**os.environ, **_GIT_ENV},
        )
    except FileNotFoundError:
        raise ValueError("Git was not found on this computer. Install Git, then try again.")
    except subprocess.TimeoutExpired:
        raise ValueError("Git took too long to answer for that folder")


def inspect(folder: str) -> dict:
    """What Gravel needs to know about a local repository before it becomes a project.

    `folder` is a path from `resolve_folder`. Raises ValueError with a plain
    reason when runs could not work from it.
    """
    top = _git(folder, "rev-parse", "--show-toplevel")
    if top.returncode != 0:
        if "not a git repository" in top.stderr.lower():
            raise ValueError("That folder is not a Git repository. Run `git init` there and make a first "
                             "commit, then import it.")
        raise ValueError(f"Git could not read that folder: {top.stderr.strip()[:300]}")
    toplevel = os.path.realpath(top.stdout.strip())
    if toplevel != os.path.realpath(folder):
        raise ValueError(f"That folder is inside a repository. Choose the repository's top folder: {toplevel}")
    head = _git(folder, "rev-parse", "HEAD")
    if head.returncode != 0:
        raise ValueError("That repository has no commits yet. Make a first commit, then import it.")
    branch = _git(folder, "symbolic-ref", "--short", "-q", "HEAD").stdout.strip()
    if not branch:
        raise ValueError("That repository is not on a branch (detached HEAD). Check out a branch, then import it.")

    origin = _git(folder, "remote", "get-url", "origin").stdout.strip()
    github_repo = None
    # A remote can itself be a path ("/srv/git/shop.git", "../shop"): that is not a GitHub repository
    if origin and not is_local(origin) and not origin.startswith((".", "file:")):
        try:
            github_repo = normalize_repo(origin)
        except ValueError:
            pass
    status = _git(folder, "status", "--porcelain")
    return {
        "path": folder,
        "name": os.path.basename(folder) or folder,
        "branch": branch,
        "commit": head.stdout.strip(),
        "github_repo": github_repo,
        # Runs start from the last commit: changes not committed yet are not part of what they see
        "uncommitted": sum(1 for line in status.stdout.splitlines() if line.strip()),
        "files": len(tracked_files(folder)),
    }


# Commits Gravel itself makes (the first commit of a folder it creates)
_IDENTITY = ("-c", "user.name=Gravel", "-c", "user.email=gravel@localhost")


def folder_name(project_name: str) -> str:
    """A folder name from a project's name: its letters and digits, the rest as dashes."""
    return re.sub(r"[^\w.-]+", "-", (project_name or "").strip()).strip("-.")[:60] or "project"


def create(parent: str, project_name: str) -> str:
    """A new folder for a project that has no code yet: an empty Git repository
    on `main` with a first commit, so engineers have something to branch from.

    `parent` comes from the settings, not from a request. A folder of that name
    that already holds something is left alone and the next free name is taken.
    Raises ValueError with a plain reason.
    """
    base = os.path.join(os.path.realpath(os.path.expanduser(parent)), folder_name(project_name))
    folder = base
    for n in range(2, 100):
        if not os.path.exists(folder) or (os.path.isdir(folder) and not os.listdir(folder)):
            break
        folder = f"{base}-{n}"
    else:
        raise ValueError(f"No free folder name for this project under {os.path.dirname(base)}")
    try:
        os.makedirs(folder, exist_ok=True)
    except OSError as exc:
        raise ValueError(f"Could not create {folder}: {exc.strerror or exc}")
    steps = (
        ("init",),
        ("symbolic-ref", "HEAD", "refs/heads/main"),  # every Git version, whatever its default branch name
        (*_IDENTITY, "commit", "--allow-empty", "-m", f"Start of {project_name.strip() or 'the project'}"),
    )
    for step in steps:
        done = _git(folder, *step)
        if done.returncode != 0:
            raise ValueError(f"Git could not set up {folder}: {done.stderr.strip()[:300]}")
    return folder


def land(folder: str, branch: str, into: str) -> dict:
    """Bring a finished task's branch into the project's main line, inside the folder.

    Only ever a fast-forward: `into` moves forward to `branch` when nothing else
    was committed to it meanwhile, and Git itself refuses when files changed in
    the folder would be overwritten. Nothing is rewritten and nothing is lost.

    Answers {"landed": bool, "already": bool, "reason": str}; `reason` says why
    not, and is empty when there was no such branch (a task that changed no code).
    """
    def answer(landed: bool, reason: str = "", already: bool = False) -> dict:
        return {"landed": landed, "already": already, "reason": reason}

    if not os.path.isdir(folder):
        return answer(False, "the folder is no longer there")
    try:
        if _git(folder, "rev-parse", "--verify", "--quiet", f"refs/heads/{branch}").returncode != 0:
            return answer(False)
        if _git(folder, "rev-parse", "--verify", "--quiet", f"refs/heads/{into}").returncode != 0:
            return answer(False, f"the folder has no branch named {into}")
        if _git(folder, "merge-base", "--is-ancestor", branch, into).returncode == 0:
            return answer(True, already=True)
        if _git(folder, "merge-base", "--is-ancestor", into, branch).returncode != 0:
            return answer(False, f"{into} has commits the task branch does not have")
        current = _git(folder, "symbolic-ref", "--short", "-q", "HEAD").stdout.strip()
        # On that branch the files in the folder move too; otherwise only the branch does
        moved = (_git(folder, "merge", "--ff-only", branch) if current == into
                 else _git(folder, "fetch", ".", f"{branch}:{into}"))
    except ValueError as exc:
        return answer(False, str(exc))
    if moved.returncode == 0:
        return answer(True)
    if "would be overwritten" in moved.stderr:
        return answer(False, "files changed in the folder would be overwritten (commit them or put them aside first)")
    lines = [line.strip() for line in moved.stderr.splitlines() if line.strip()]
    return answer(False, (lines[0] if lines else "Git refused the merge")[:300])


def tracked_files(folder: str) -> list[str]:
    """Paths Git tracks in the folder, `/`-separated. Ignored and untracked files are left out."""
    listed = _git(folder, "ls-files", "-z", timeout=120)
    if listed.returncode != 0:
        raise ValueError(f"Git could not list the files in that folder: {listed.stderr.strip()[:300]}")
    return [path for path in listed.stdout.split("\0") if path]
