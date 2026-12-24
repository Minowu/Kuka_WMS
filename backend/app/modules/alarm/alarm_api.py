from typing import Annotated

from fastapi import APIRouter, Depends, WebSocket
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.core.roles import ROLE_ADMIN
from app.modules.alarm import alarm_service
from app.modules.alarm.alarm_hub import alarm_hub
from app.modules.alarm.alarm_schema import (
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


@alarm_router.websocket("/alarm/ws")
async def alarm_websocket(websocket: WebSocket) -> None:
    await alarm_hub.serve(websocket)
