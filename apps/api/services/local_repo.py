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


def tracked_files(folder: str) -> list[str]:
    """Paths Git tracks in the folder, `/`-separated. Ignored and untracked files are left out."""
    listed = _git(folder, "ls-files", "-z", timeout=120)
    if listed.returncode != 0:
        raise ValueError(f"Git could not list the files in that folder: {listed.stderr.strip()[:300]}")
    return [path for path in listed.stdout.split("\0") if path]
