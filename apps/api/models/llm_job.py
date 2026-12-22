from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from db.base import BaseModel


class LlmJob(BaseModel):
    """A server-side model call handed to the user's own local runner (keyless projects).

    services/runner_jobs.py creates it and waits; the runner claims it, runs the
    prompt through the AI CLI it is signed in to, and posts the text back.
    """
    __tablename__ = "llm_jobs"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # pending → claimed → done | failed
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    model: Mapped[str | None] = mapped_column(String(100), nullable=True)
    system: Mapped[str | None] = mapped_column(Text, nullable=True)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    json_schema: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    max_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=4000)
    runtime_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    result_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    tokens_in: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tokens_out: Mapped[int | None] = mapped_column(Integer, nullable=True)
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
