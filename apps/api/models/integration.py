import enum

from sqlalchemy import Boolean, String
from sqlalchemy.orm import Mapped, mapped_column

from db.base import BaseModel, TimestampMixin


class GitProvider(str, enum.Enum):
    github = "github"


class GitIntegration(BaseModel, TimestampMixin):
    __tablename__ = "git_integrations"

    owner_id:               Mapped[str]       = mapped_column(String(36), index=True)
    organization_id:        Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)
    provider:               Mapped[str]       = mapped_column(String(20))   # GitProvider value
    name:                   Mapped[str]       = mapped_column(String(120))  # display name
    base_url:               Mapped[str | None] = mapped_column(String(500)) # GitHub Enterprise; empty for github.com
    access_token_encrypted: Mapped[str | None] = mapped_column(String(2000))
    default_branch:         Mapped[str]       = mapped_column(String(100), default="main")
    is_active:              Mapped[bool]      = mapped_column(Boolean, default=True)
