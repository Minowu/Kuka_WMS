from time import time
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.modules.alarm.alarm_model import SETTINGS_ID, AlarmSetting
from app.modules.alarm.alarm_schema import (
    AlarmRobot,
    AlarmSettingsResponse,
    AlarmSettingsUpdate,
    AlarmStateResponse,
)


def get_or_create_settings(db: Session) -> AlarmSetting:
    row = db.get(AlarmSetting, SETTINGS_ID)
    if row:
        return row
    row = AlarmSetting(id=SETTINGS_ID, alarm_enabled=False, confirm_polls=3)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _as_text(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _to_robot(raw: Any) -> Optional[AlarmRobot]:
    if not isinstance(raw, dict):
        return None
    robot_id = _as_text(raw.get("id"))
    if not robot_id:
        return None
    kuka = raw.get("kuka")
    if not isinstance(kuka, dict):
        return AlarmRobot(id=robot_id, status=None, connection=None, info=None)
    return AlarmRobot(
        id=robot_id,
        status=_as_text(kuka.get("status")),
        connection=_as_text(kuka.get("connection")),
        info=_as_text(kuka.get("info")),
    )


def _read_kuka_source(payload: dict[str, Any]) -> tuple[bool, Optional[float]]:
    sources = payload.get("sources")
    if not isinstance(sources, dict):
        return False, None
    kuka = sources.get("kuka")
    if not isinstance(kuka, dict):
        return False, None
    ok = bool(kuka.get("ok"))
    age_raw = kuka.get("age")
    try:
        age = float(age_raw) if age_raw is not None else None
    except (TypeError, ValueError):
        age = None
    return ok, age


def build_alarm_state(
    db: Session,
    payload: Optional[dict[str, Any]],
    polled_at: Optional[float] = None,
) -> AlarmStateResponse:
    settings_row = get_or_create_settings(db)
    stamp = time() if polled_at is None else polled_at
    if payload is None:
        return AlarmStateResponse(
            alarm_enabled=settings_row.alarm_enabled,
            confirm_polls=settings_row.confirm_polls,
            monitor_ok=False,
            kuka_source_ok=False,
            kuka_source_age=None,
            robots=[],
            polled_at=stamp,
        )

    robots_raw = payload.get("robots")
    robots: list[AlarmRobot] = []
    if isinstance(robots_raw, list):
        for item in robots_raw:
            robot = _to_robot(item)
            if robot:
                robots.append(robot)

    kuka_source_ok, kuka_source_age = _read_kuka_source(payload)
    return AlarmStateResponse(
        alarm_enabled=settings_row.alarm_enabled,
        confirm_polls=settings_row.confirm_polls,
        monitor_ok=True,
        kuka_source_ok=kuka_source_ok,
        kuka_source_age=kuka_source_age,
        robots=robots,
        polled_at=stamp,
    )


def update_alarm_settings(db: Session, body: AlarmSettingsUpdate) -> AlarmSettingsResponse:
    row = get_or_create_settings(db)
    if body.alarm_enabled is not None:
        row.alarm_enabled = body.alarm_enabled
    if body.confirm_polls is not None:
        row.confirm_polls = body.confirm_polls
    db.commit()
    db.refresh(row)
    return AlarmSettingsResponse(
        alarm_enabled=row.alarm_enabled,
        confirm_polls=row.confirm_polls,
    )
