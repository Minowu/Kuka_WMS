from typing import Optional

from pydantic import BaseModel, Field


class AlarmRobot(BaseModel):
    id: str
    status: Optional[str] = None
    connection: Optional[str] = None
    info: Optional[str] = None


class AlarmStateResponse(BaseModel):
    alarm_enabled: bool
    confirm_polls: int
    monitor_ok: bool
    kuka_source_ok: bool
    kuka_source_age: Optional[float] = None
    robots: list[AlarmRobot]
    polled_at: float = 0


class AlarmSettingsUpdate(BaseModel):
    alarm_enabled: Optional[bool] = None
    confirm_polls: Optional[int] = Field(None, ge=1, le=20)


class AlarmSettingsResponse(BaseModel):
    alarm_enabled: bool
    confirm_polls: int
