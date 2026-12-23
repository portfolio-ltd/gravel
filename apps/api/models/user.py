from sqlalchemy import JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from db.base import BaseModel


class User(BaseModel):
    """The one person an installation belongs to (services/users.py local_user)."""
    __tablename__ = "users"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    # Fernet-encrypted JSON blob: {"openai": "sk-...", "anthropic": "sk-ant-...", "grok": "xai-..."}
    api_keys_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Preferences: appearance (opaque to the API), plus the AI engine and backup folder the API reads
    preferences: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    projects = relationship("Project", back_populates="owner", cascade="all, delete-orphan")
    engineers = relationship("Engineer", back_populates="owner", cascade="all, delete-orphan")
