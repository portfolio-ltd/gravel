from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from db.base import BaseModel


class Organization(BaseModel):
    """The workspace everything belongs to. An installation has exactly one
    (services/organizations.py); rows carry its id as `organization_id`."""
    __tablename__ = "organizations"

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), nullable=False, unique=True, index=True)
