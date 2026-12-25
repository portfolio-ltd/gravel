from datetime import datetime

from pydantic import BaseModel, field_validator


class TagOut(BaseModel):
    id: str
    organization_id: str
    name: str
    color: str
    created_at: datetime

    model_config = {"from_attributes": True}


def _tag_name(value: str | None) -> str | None:
    if value is None:
        return None
    value = " ".join(value.split())
    if not value:
        raise ValueError("A tag needs a name")
    return value


class TagCreate(BaseModel):
    name: str
    color: str = "#6366f1"

    _name = field_validator("name")(_tag_name)


class TagUpdate(BaseModel):
    name: str | None = None
    color: str | None = None

    _name = field_validator("name")(_tag_name)


class TagIdsIn(BaseModel):
    tag_ids: list[str]
