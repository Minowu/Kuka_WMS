"""add alarm_settings

Revision ID: c7d8e9f0a1b2
Revises: f2a3b4c5d6e7
Create Date: 2026-12-22 11:31:00.000000

"""
from alembic import op
import sqlalchemy as sa

revision = "c7d8e9f0a1b2"
down_revision = "f2a3b4c5d6e7"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "alarm_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("alarm_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("confirm_polls", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.execute(
        "INSERT INTO alarm_settings (id, alarm_enabled, confirm_polls) VALUES (1, false, 3)"
    )


def downgrade():
    op.drop_table("alarm_settings")
