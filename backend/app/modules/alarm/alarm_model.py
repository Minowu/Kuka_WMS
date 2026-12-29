from sqlalchemy import Boolean, Column, DateTime, Integer, String, func

from app.core.database import Base

SETTINGS_ID = 1
EVENT_TEXT_MAX_LENGTH = 255


class AlarmSetting(Base):
    __tablename__ = "alarm_settings"

    id = Column(Integer, primary_key=True)
    alarm_enabled = Column(Boolean, nullable=False, default=False, server_default="false")
    confirm_polls = Column(Integer, nullable=False, default=3, server_default="3")
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AlarmEvent(Base):
    __tablename__ = "alarm_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    robot_id = Column(Integer, nullable=False)
    error_message = Column(String(EVENT_TEXT_MAX_LENGTH), nullable=False)
    solution = Column(String(EVENT_TEXT_MAX_LENGTH), nullable=True)
    occurred_at = Column(DateTime(timezone=True), nullable=False, index=True)
