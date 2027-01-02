from __future__ import annotations

from datetime import datetime

from pydantic import AliasChoices, BaseModel, Field

from config import settings
from schemas.changelog import ChangelogOut
from schemas.task import TaskOut


class ProjectCreate(BaseModel):
    name: str
    default_model: str = settings.DEFAULT_MODEL
    # A GitHub address, or the full path of a Git repository on this computer
    repo_url: str | None = None
    default_branch: str = "main"
    workflow_id: str | None = None
    # Built-in workflow template key (services/sdlc.py); reuses or creates the
    # org's workflow for it. Ignored when workflow_id is given.
    workflow_template: str | None = None
    issues_repo: str | None = None
    post_issue_comments: bool = False
    # When a task finishes, start the next one that waits
    keep_going: bool = False


class FolderCheckIn(BaseModel):
    path: str


class FolderCheckOut(BaseModel):
    """A folder on this computer that can be a project's code (services/local_repo.py)."""
    path: str
    name: str
    branch: str
    commit: str
    github_repo: str | None = None
    uncommitted: int = 0
    files: int = 0


class ProjectUpdate(BaseModel):
    name: str | None = None
    default_model: str | None = None
    repo_url: str | None = None
    default_branch: str | None = None
    workflow_id: str | None = None
    issues_repo: str | None = None
    post_issue_comments: bool | None = None
    keep_going: bool | None = None


class DesignFileOut(BaseModel):
    id: str
    filename: str
    file_path: str

    model_config = {"from_attributes": True}


class ProjectOut(BaseModel):
    id: str
    name: str
    # empty | ready | active | done, read off the tasks (models/project.py)
    state: str = "empty"
    # Counted from the tasks when they are loaded (models/project.py: done_percent)
    progress: int = Field(validation_alias=AliasChoices("done_percent", "progress"))
    owner_id: str
    default_model: str
    repo_url: str | None = None
    default_branch: str = "main"
    workflow_id: str | None = None
    issues_repo: str | None = None
    post_issue_comments: bool = False
    keep_going: bool = False
    created_at: datetime
    updated_at: datetime
    design_files: list[DesignFileOut] = []

    model_config = {"from_attributes": True}


class ProjectDetail(ProjectOut):
    tasks: list[TaskOut] = []
    changelog: list[ChangelogOut] = []
