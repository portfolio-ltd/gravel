from __future__ import annotations

from datetime import datetime
from typing import Optional

from pydantic import BaseModel


class GitIntegrationCreate(BaseModel):
    provider: str          # "github"
    name: str
    base_url: Optional[str] = None
    access_token: Optional[str] = None
    default_branch: str = "main"


class GitIntegrationUpdate(BaseModel):
    name: Optional[str] = None
    base_url: Optional[str] = None
    access_token: Optional[str] = None   # new token replaces old
    default_branch: Optional[str] = None
    is_active: Optional[bool] = None


class GitIntegrationOut(BaseModel):
    id: str
    owner_id: str
    provider: str
    name: str
    base_url: Optional[str]
    default_branch: str
    is_active: bool
    has_token: bool   # true if a token is stored (never expose the token itself)
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
