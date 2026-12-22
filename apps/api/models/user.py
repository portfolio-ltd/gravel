import enum

from sqlalchemy import JSON, Boolean, String, Text
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from db.base import BaseModel


class UserRole(str, enum.Enum):
    admin = "admin"
    developer = "developer"
    qa = "qa"
    product = "product"
    devops = "devops"


class User(BaseModel):
    __tablename__ = "users"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    role: Mapped[UserRole] = mapped_column(SAEnum(UserRole, native_enum=False, length=50), nullable=False, default=UserRole.developer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Fernet-encrypted JSON blob: {"openai": "sk-...", "anthropic": "sk-ant-...", "groq": "gsk_..."}
    api_keys_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    # UI preferences (theme, accent, density, board layout...) — opaque to the API
    preferences: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    projects = relationship("Project", back_populates="owner", cascade="all, delete-orphan")
    engineers = relationship("Engineer", back_populates="owner", cascade="all, delete-orphan")
