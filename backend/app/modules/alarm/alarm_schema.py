from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class AlarmRobot(BaseModel):
    id: str
    status: Optional[str] = None
    connection: Optional[str] = None
    message: Optional[str] = None


class AlarmStateResponse(BaseModel):
    alarm_enabled: bool
    confirm_polls: int
    monitor_ok: bool
    kuka_source_ok: bool
    kuka_source_age: Optional[float] = None
    robots: list[AlarmRobot]
    fault_robot_ids: list[str] = Field(default_factory=list)
    polled_at: float = 0


class AlarmSettingsUpdate(BaseModel):
    alarm_enabled: Optional[bool] = None
    confirm_polls: Optional[int] = Field(None, ge=1, le=20)


class AlarmSettingsResponse(BaseModel):
    alarm_enabled: bool
    confirm_polls: int


class AlarmEventResponse(BaseModel):
    id: int
    robot_id: int
    error_message: str
    solution: Optional[str] = None
    occurred_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AlarmEventListResponse(BaseModel):
    items: list[AlarmEventResponse]
    total: int
    page: int
    page_size: int
