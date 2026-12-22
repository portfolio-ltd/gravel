"""Bring the database to the current schema when the app starts."""
from pathlib import Path

from sqlalchemy import create_engine, inspect

from config import settings

_API_DIR = Path(__file__).resolve().parent.parent


def upgrade() -> None:
    """Run Alembic to head. A database that predates migrations (tables but no
    alembic_version) is taken to be at the baseline. Call from a worker thread:
    Alembic's env runs its own event loop."""
    from alembic.config import Config

    from alembic import command

    cfg = Config(str(_API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(_API_DIR / "alembic"))
    cfg.attributes["configure_logger"] = False
    sync_url = settings.DATABASE_URL.replace("+aiosqlite", "")
    engine = create_engine(sync_url)
    try:
        tables = set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
    if "users" in tables and "alembic_version" not in tables:
        command.stamp(cfg, "001")
    command.upgrade(cfg, "head")
