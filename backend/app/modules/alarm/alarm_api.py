from typing import Annotated

from fastapi import APIRouter, Depends, Query, WebSocket
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.core.roles import ROLE_ADMIN
from app.modules.alarm import alarm_service
from app.modules.alarm.alarm_hub import alarm_hub
from app.modules.alarm.alarm_schema import (
    AlarmEventListResponse,
    AlarmSettingsResponse,
    AlarmSettingsUpdate,
)
from app.modules.auth.auth_model import User

alarm_router = APIRouter(tags=["Alarm"])

DbSession = Annotated[Session, Depends(get_db)]
AdminUser = Annotated[User, Depends(require_role(ROLE_ADMIN))]


@alarm_router.patch(
    "/alarm/settings",
    response_model=AlarmSettingsResponse,
    name="update_alarm_settings",
)
def patch_alarm_settings(body: AlarmSettingsUpdate, db: DbSession, _: AdminUser):
    settings_row = alarm_service.update_alarm_settings(db, body)
    alarm_hub.notify_settings_changed(settings_row)
    return settings_row


@alarm_router.get(
    "/alarm/events",
    response_model=AlarmEventListResponse,
    name="list_alarm_events",
)
def get_alarm_events(
    db: DbSession,
    _: AdminUser,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    return alarm_service.list_alarm_events(db, page=page, page_size=page_size)


@alarm_router.websocket("/alarm/ws")
async def alarm_websocket(websocket: WebSocket) -> None:
    await alarm_hub.serve(websocket)
