from functools import lru_cache
from pathlib import Path

from cryptography.fernet import Fernet
from pydantic import model_validator
from pydantic_settings import BaseSettings


def _find_env_file() -> list[str]:
    """Walk up from this file's directory to find the monorepo-root .env."""
    current = Path(__file__).resolve().parent
    for _ in range(6):
        candidate = current / ".env"
        if candidate.exists():
            return [str(candidate)]
        current = current.parent
    return [".env"]  # fallback to cwd


class Settings(BaseSettings):
    # ── Database ──────────────────────────────────────────────────────────────
    # Empty = gravel.db in the data folder
    DATABASE_URL: str = ""

    # ── Local access ──────────────────────────────────────────────────────────
    # The desktop app generates this per install and passes it to its window and
    # runner; calls without it are refused. Empty (development) accepts any caller,
    # so only run that way bound to localhost.
    LOCAL_TOKEN: str = ""

    # ── Encryption ────────────────────────────────────────────────────────────
    ENCRYPTION_KEY: str = ""

    # ── CORS ──────────────────────────────────────────────────────────────────
    ALLOWED_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # ── LLM defaults ──────────────────────────────────────────────────────────
    # Model used when a stage/engineer/project doesn't name one (precedence in
    # services/llm.py resolve_model). Any id from
    # services/model_catalog.py works; keys are BYOK per user.
    DEFAULT_MODEL: str = "claude-opus-5-5"

    # ── Misc ──────────────────────────────────────────────────────────────────
    SHOW_DOCS: bool = True
    DEBUG: bool = False
    UPLOAD_DIR: str = ""  # empty = uploads/ in the data folder

    # ── This installation ─────────────────────────────────────────────────────
    # Where the database, uploads, task checkouts and connection.json live.
    # Empty = the platform's app-data folder (see data_dir).
    DATA_DIR: str = ""
    # How the built-in runner and the `gravel` CLI reach this API
    SELF_URL: str = "http://127.0.0.1:47810"
    # Keep a `gravel work` process running for the chosen AI CLI (services/local_runner.py)
    BUILTIN_RUNNER: bool = True
    RUNTIME_PATH: str = ""  # apps/runtime; empty = next to apps/api
    # Where a project that has no code yet gets its folder the first time an
    # engineer works on it (services/local_repo.py create). Empty = ~/Gravel
    PROJECTS_DIR: str = ""
    WEB_DIR: str = ""  # the web UI's static export; empty = apps/web/out next to apps/api

    # ── Runners ───────────────────────────────────────────────────────────────
    RUNTIME_POLL_INTERVAL_SECONDS: int = 5
    RUNTIME_HEARTBEAT_INTERVAL_SECONDS: int = 60

    # ── Code graph ────────────────────────────────────────────────────────────
    # Map a project's repository when it is created with (or switched to) a repo
    CODE_GRAPH_AUTO_BUILD: bool = True
    CODE_GRAPH_MAX_ARCHIVE_MB: int = 100

    # ── Local runners ─────────────────────────────────────────────────────────
    # How long a keyless model call waits for the user's runner to answer
    RUNNER_JOB_TIMEOUT_SECONDS: int = 240

    model_config = {
        "env_file": _find_env_file(),
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }

    @model_validator(mode="after")
    def _fill_paths(self) -> "Settings":
        if not self.DATABASE_URL:
            self.DATABASE_URL = f"sqlite+aiosqlite:///{self.data_dir / 'gravel.db'}"
        if not self.UPLOAD_DIR:
            self.UPLOAD_DIR = str(self.data_dir / "uploads")
        return self

    @property
    def data_dir(self) -> Path:
        import os
        import sys
        if self.DATA_DIR:
            path = Path(self.DATA_DIR)
        elif sys.platform == "darwin":
            path = Path.home() / "Library" / "Application Support" / "Gravel"
        elif os.name == "nt":
            path = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming") / "Gravel"
        else:
            path = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "gravel"
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def is_sqlite(self) -> bool:
        return "sqlite" in self.DATABASE_URL

    @property
    def allowed_origins_list(self) -> list[str]:
        return [o.strip() for o in self.ALLOWED_ORIGINS.split(",")]

    @property
    def fernet(self) -> Fernet:
        return _fernet_for(self.ENCRYPTION_KEY or _stored_key(self.data_dir))


def _stored_key(data_dir: Path) -> str:
    """This installation's encryption key for saved API keys and tokens: created once,
    kept in the data folder readable only by the owner."""
    import os
    path = data_dir / "secret.key"
    if path.exists():
        return path.read_text().strip()
    key = Fernet.generate_key().decode()
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as handle:
        handle.write(key)
    return key


@lru_cache
def _fernet_for(key: str) -> Fernet:
    return Fernet(key.encode())


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
