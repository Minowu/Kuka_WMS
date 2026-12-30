"""add fleet_task cancel_mode

Revision ID: e9f0a1b2c3d4
Revises: d8e9f0a1b2c3
Create Date: 2026-12-29 14:55:00.000000

"""
from alembic import op
import sqlalchemy as sa

revision = "e9f0a1b2c3d4"
down_revision = "d8e9f0a1b2c3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("fleet_task", sa.Column("cancel_mode", sa.String(length=30), nullable=True))


def downgrade():
    op.drop_column("fleet_task", "cancel_mode")
