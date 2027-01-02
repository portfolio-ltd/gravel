"""keep going: a project can start its next task when one finishes

Revision ID: 004
Revises: 003
Create Date: 2027-01-02 10:00:00.000000
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = '004'
down_revision: Union[str, None] = '003'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Off for every project that exists: nothing starts by itself until the person asks for it
    with op.batch_alter_table('projects', schema=None) as batch_op:
        batch_op.add_column(sa.Column('keep_going', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    with op.batch_alter_table('projects', schema=None) as batch_op:
        batch_op.drop_column('keep_going')
