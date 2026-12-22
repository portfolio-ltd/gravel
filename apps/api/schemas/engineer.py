from datetime import datetime

from pydantic import BaseModel

from models.engineer import EngineerStatus


class EngineerUpdate(BaseModel):
    name: str | None = None
    template: str | None = None
    skills_markdown: str | None = None
    model_provider: str | None = None
    model_name: str | None = None


class RuntimeOut(BaseModel):
    id: str
    status_message: str | None = None
    current_task_run_id: str | None = None
    started_at: datetime
    stopped_at: datetime | None
    last_heartbeat_at: datetime | None
    is_active: bool
    host_label: str | None = None
    executor: str | None = None
    online: bool = False            # active and heartbeating

    model_config = {"from_attributes": True}


class EngineerOut(BaseModel):
    id: str
    name: str
    template: str
    skills_markdown: str | None
    status: EngineerStatus
    owner_id: str
    model_provider: str
    model_name: str
    created_at: datetime
    runtimes: list[RuntimeOut] = []

    model_config = {"from_attributes": True}
