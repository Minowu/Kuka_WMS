from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_role
from app.core.roles import ROLE_ADMIN
from app.modules.alarm import alarm_service
from app.modules.alarm.alarm_schema import (
    AlarmSettingsResponse,
    AlarmSettingsUpdate,
    AlarmStateResponse,
)
from app.modules.auth.auth_model import User

alarm_router = APIRouter(tags=["Alarm"])

DbSession = Annotated[Session, Depends(get_db)]
AdminUser = Annotated[User, Depends(require_role(ROLE_ADMIN))]


@alarm_router.get("/alarm/state", response_model=AlarmStateResponse, name="get_alarm_state")
def get_alarm_state(db: DbSession, _: AdminUser):
    return alarm_service.get_alarm_state(db)


@alarm_router.patch(
    "/alarm/settings",
    response_model=AlarmSettingsResponse,
    name="update_alarm_settings",
)
def patch_alarm_settings(body: AlarmSettingsUpdate, db: DbSession, _: AdminUser):
    return alarm_service.update_alarm_settings(db, body)
