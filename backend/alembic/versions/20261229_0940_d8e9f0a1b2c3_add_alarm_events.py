"""add alarm_events

Revision ID: d8e9f0a1b2c3
Revises: c7d8e9f0a1b2
Create Date: 2026-12-29 09:40:00.000000

"""
from alembic import op
import sqlalchemy as sa

revision = "d8e9f0a1b2c3"
down_revision = "c7d8e9f0a1b2"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "alarm_events",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("robot_id", sa.Integer(), nullable=False),
        sa.Column("error_message", sa.String(length=255), nullable=False),
        sa.Column("solution", sa.String(length=255), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_alarm_events_occurred_at", "alarm_events", ["occurred_at"])


def downgrade():
    op.drop_index("ix_alarm_events_occurred_at", table_name="alarm_events")
    op.drop_table("alarm_events")
