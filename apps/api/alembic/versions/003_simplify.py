"""one way to do each thing: loops instead of rework edges, no project phase,
PRD files become PRDs, engineers without a model

Revision ID: 003
Revises: 002
Create Date: 2026-12-25 10:00:00.000000
"""
import logging
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = '003'
down_revision: Union[str, None] = '002'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

logger = logging.getLogger("alembic.runtime.migration")

loops = sa.table(
    'workflow_loops',
    sa.column('id', sa.String), sa.column('workflow_id', sa.String), sa.column('name', sa.String),
    sa.column('goal', sa.Text), sa.column('entry_stage_id', sa.String), sa.column('check_stage_id', sa.String),
    sa.column('max_iterations', sa.Integer), sa.column('max_cost_usd', sa.Float),
    sa.column('on_exhausted', sa.String), sa.column('carry_feedback', sa.Boolean),
    sa.column('created_at', sa.DateTime), sa.column('updated_at', sa.DateTime),
)
prds = sa.table(
    'prds',
    sa.column('id', sa.String), sa.column('organization_id', sa.String), sa.column('title', sa.String),
    sa.column('summary', sa.Text), sa.column('body_markdown', sa.Text), sa.column('status', sa.String),
    sa.column('created_by_user_id', sa.String),
    sa.column('created_at', sa.DateTime), sa.column('updated_at', sa.DateTime),
)


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _rework_edges_to_loops(conn) -> None:
    """A stage's rework edge (back to a target, at most N attempts) becomes a loop
    from that target to the stage with at most N passes. A stage that already
    checks a loop keeps it: the loop was what ran."""
    stages = conn.execute(sa.text(
        "SELECT id, workflow_id, name, rework_target_stage_id, max_rework_attempts FROM workflow_stages"
    )).all()
    workflow_of = {s.id: s.workflow_id for s in stages}
    checked = {row[0] for row in conn.execute(sa.text("SELECT check_stage_id FROM workflow_loops"))}
    for stage in stages:
        target = stage.rework_target_stage_id
        if not target or target == stage.id or stage.id in checked:
            continue
        if workflow_of.get(target) != stage.workflow_id:
            continue  # the target is gone or belongs elsewhere: the edge led nowhere
        conn.execute(loops.insert().values(
            id=str(uuid.uuid4()), workflow_id=stage.workflow_id, name=f"{stage.name} loop"[:200], goal=None,
            entry_stage_id=target, check_stage_id=stage.id,
            max_iterations=max(1, int(stage.max_rework_attempts or 3)), max_cost_usd=None,
            on_exhausted="ask_human", carry_feedback=True, created_at=_now(), updated_at=_now(),
        ))


def _prd_files_to_prds(conn) -> None:
    """A PRD file attached to a project becomes a PRD under PRDs, so its text
    stays reachable once the project no longer points at the file. A file that
    is missing or holds no text is skipped; the file itself is left where it is."""
    rows = conn.execute(sa.text(
        "SELECT id, name, owner_id, organization_id, prd_file_path FROM projects WHERE prd_file_path IS NOT NULL"
    )).all()
    for row in rows:
        try:
            from services.parser import read_prd_bytes
            path = Path(row.prd_file_path)
            if not row.organization_id or not path.is_file():
                continue
            text = read_prd_bytes(path.name, path.read_bytes())
            if not text:
                continue
            # Stored names look like "1a2b3c4d-requirements.pdf"
            stem = re.sub(r"^[0-9a-f]{8}-", "", path.stem)
            title = f"{re.sub(r'[-_]+', ' ', stem).strip() or 'PRD'} ({row.name})"
            conn.execute(prds.insert().values(
                id=str(uuid.uuid4()), organization_id=row.organization_id, title=title[:300], summary=None,
                body_markdown=text, status="draft", created_by_user_id=row.owner_id,
                created_at=_now(), updated_at=_now(),
            ))
        except Exception as exc:  # one unreadable file must not stop the upgrade
            logger.warning("PRD file of project %s was not carried over: %s", row.id, exc)


def upgrade() -> None:
    conn = op.get_bind()
    _rework_edges_to_loops(conn)
    _prd_files_to_prds(conn)

    with op.batch_alter_table('workflow_stages', schema=None) as batch_op:
        batch_op.drop_column('rework_target_stage_id')
        batch_op.drop_column('max_rework_attempts')
    with op.batch_alter_table('projects', schema=None) as batch_op:
        batch_op.drop_column('status')
        batch_op.drop_column('prd_file_path')
    with op.batch_alter_table('engineers', schema=None) as batch_op:
        batch_op.drop_column('model_provider')
        batch_op.drop_column('model_name')


def downgrade() -> None:
    # The columns come back with their defaults; what they held is not restored
    with op.batch_alter_table('engineers', schema=None) as batch_op:
        batch_op.add_column(sa.Column('model_name', sa.String(length=100), nullable=False, server_default=''))
        batch_op.add_column(sa.Column('model_provider', sa.String(length=50), nullable=False,
                                      server_default='anthropic'))
    with op.batch_alter_table('projects', schema=None) as batch_op:
        batch_op.add_column(sa.Column('prd_file_path', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('status', sa.String(length=50), nullable=False, server_default='running'))
    with op.batch_alter_table('workflow_stages', schema=None) as batch_op:
        batch_op.add_column(sa.Column('max_rework_attempts', sa.Integer(), nullable=False, server_default='3'))
        batch_op.add_column(sa.Column('rework_target_stage_id', sa.String(length=36), nullable=True))
