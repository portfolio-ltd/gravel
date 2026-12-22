from functools import lru_cache
from pathlib import Path

from cryptography.fernet import Fernet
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
    DATABASE_URL: str = "sqlite+aiosqlite:///./gravel.db"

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
    UPLOAD_DIR: str = "./uploads"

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

    @property
    def is_sqlite(self) -> bool:
        return "sqlite" in self.DATABASE_URL

    @property
    def allowed_origins_list(self) -> list[str]:
        return [o.strip() for o in self.ALLOWED_ORIGINS.split(",")]

    @property
    def fernet(self) -> Fernet:
        return _fernet_for(self.ENCRYPTION_KEY)


@lru_cache
def _fernet_for(key: str) -> Fernet:
    # Stable within the process even when ENCRYPTION_KEY is unset, so values
    # encrypted during this run can still be read back during this run.
    resolved = key or Fernet.generate_key().decode()
    return Fernet(resolved.encode())


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
