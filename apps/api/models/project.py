from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, false
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.orm import Mapped, mapped_column, relationship

from config import settings
from db.base import BaseModel


class Project(BaseModel):
    __tablename__ = "projects"

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    progress: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # owner_id is "created by"; organization_id scopes access
    owner_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    organization_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    default_model: Mapped[str] = mapped_column(String(100), default=settings.DEFAULT_MODEL, nullable=False)
    repo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    default_branch: Mapped[str] = mapped_column(String(100), default="main", nullable=False)
    workflow_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("workflows.id", ondelete="SET NULL"), nullable=True
    )
    # GitHub Issues sync: "owner/repo" to import from, and whether stage
    # results are posted back to the issue as comments
    issues_repo: Mapped[str | None] = mapped_column(String(300), nullable=True)
    post_issue_comments: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Keep going: when a task finishes, start the next one that waits (services/task_graph.py start_next)
    keep_going: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=false())

    owner = relationship("User", back_populates="projects")
    design_files = relationship("ProjectDesignFile", back_populates="project", cascade="all, delete-orphan")
    tasks = relationship("Task", back_populates="project", cascade="all, delete-orphan", order_by="Task.position")
    changelog = relationship(
        "ChangelogEntry", back_populates="project",
        cascade="all, delete-orphan",
        order_by="ChangelogEntry.created_at.desc()"
    )

    # Set by services/projects.py when the project is loaded: has any task ever been given a run?
    has_runs = False

    @property
    def done_percent(self) -> int:
        """Share of the tasks that are done, 0 to 100, counted from the tasks
        when they are loaded. The stored `progress` is only rewritten when a
        task changes status, so it goes stale when tasks are added or deleted."""
        if "tasks" in sa_inspect(self).unloaded:
            return self.progress
        tasks = list(self.tasks)
        if not tasks:
            return 0
        return int(sum(1 for t in tasks if t.status.value == "done") / len(tasks) * 100)

    @property
    def state(self) -> str:
        """Where the project stands, read off its tasks: empty (no tasks), ready
        (none started), active, or done (every task finished). Nothing is stored."""
        if "tasks" in sa_inspect(self).unloaded:
            return "empty"
        tasks = list(self.tasks)
        if not tasks:
            return "empty"
        if all(t.status.value == "done" for t in tasks):
            return "done"
        if self.has_runs or any(t.status.value != "pending" or t.workflow_stage_id for t in tasks):
            return "active"
        return "ready"


class ProjectDesignFile(BaseModel):
    __tablename__ = "project_design_files"

    project_id: Mapped[str] = mapped_column(String(36), ForeignKey("projects.id"), nullable=False, index=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_path: Mapped[str] = mapped_column(Text, nullable=False)

    project = relationship("Project", back_populates="design_files")
