"""add item.is_empty_rack boolean

Revision ID: f2a3b4c5d6e7
Revises: d9e0f1a2b3c4
Create Date: 2026-12-11 17:41:00.000000

"""
from alembic import op
import sqlalchemy as sa

revision = "f2a3b4c5d6e7"
down_revision = "d9e0f1a2b3c4"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "item",
        sa.Column(
            "is_empty_rack",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )


def downgrade():
    op.drop_column("item", "is_empty_rack")
