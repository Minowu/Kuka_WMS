from sqlalchemy import Boolean, Column, DateTime, Integer, func

from app.core.database import Base

SETTINGS_ID = 1


class AlarmSetting(Base):
    __tablename__ = "alarm_settings"

    id = Column(Integer, primary_key=True)
    alarm_enabled = Column(Boolean, nullable=False, default=False, server_default="false")
    confirm_polls = Column(Integer, nullable=False, default=3, server_default="3")
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
