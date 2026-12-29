from __future__ import annotations

import asyncio
import contextlib
import json
import time
from typing import Any, Optional

from fastapi import WebSocket, WebSocketDisconnect
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import db_session
from app.core.logger import get_logger
from app.modules.alarm.alarm_client import fetch_monitor_state_async
from app.modules.alarm.alarm_schema import (
    AlarmRobot,
    AlarmSettingsResponse,
    AlarmStateResponse,
)
from app.modules.alarm.alarm_service import build_alarm_state, record_alarm_events
from app.modules.alarm.alarm_tracker import AlarmTracker
from app.socket.ws_manager import (
    AUTH_TIMEOUT_SECONDS,
    WS_CLOSE_AUTH_FAILED,
    authenticate_ws_token,
)

logger = get_logger("wms.alarm")

WS_CLOSE_FORBIDDEN = 4403
SEND_TIMEOUT_SECONDS = 2.0


class AlarmHub:
    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()
        self._task: Optional[asyncio.Task] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._tracker = AlarmTracker()
        self.last_state: Optional[AlarmStateResponse] = None

    async def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._poll_loop())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task
        self._task = None
        for websocket in list(self._clients):
            with contextlib.suppress(Exception):
                await websocket.close()
        self._clients.clear()

    def notify_settings_changed(self, settings_row: AlarmSettingsResponse) -> None:
        if self._loop is None or not self._loop.is_running():
            return
        asyncio.run_coroutine_threadsafe(
            self._apply_settings(settings_row),
            self._loop,
        )

    async def serve(self, websocket: WebSocket) -> None:
        await websocket.accept()
        try:
            raw_auth = await asyncio.wait_for(
                websocket.receive_text(),
                timeout=AUTH_TIMEOUT_SECONDS,
            )
            auth_msg = json.loads(raw_auth)
        except Exception:
            with contextlib.suppress(Exception):
                await websocket.close(
                    code=WS_CLOSE_AUTH_FAILED,
                    reason="Authentication timeout or invalid JSON",
                )
            return

        if not isinstance(auth_msg, dict) or auth_msg.get("type") != "auth":
            with contextlib.suppress(Exception):
                await websocket.close(
                    code=WS_CLOSE_AUTH_FAILED,
                    reason="First message must be auth",
                )
            return

        user_info = authenticate_ws_token(str(auth_msg.get("token") or ""))
        if not user_info:
            with contextlib.suppress(Exception):
                await websocket.close(
                    code=WS_CLOSE_AUTH_FAILED,
                    reason="Invalid or expired token",
                )
            return

        if not user_info.get("is_admin"):
            with contextlib.suppress(Exception):
                await websocket.close(code=WS_CLOSE_FORBIDDEN, reason="Admin only")
            return

        self._clients.add(websocket)
        await self._send(websocket, {"type": "auth_ok"})
        if self.last_state is not None:
            await self._send_state(websocket, self.last_state)

        exp_ts = user_info.get("exp")
        try:
            while True:
                now_ts = time.time()
                if exp_ts is not None and now_ts >= float(exp_ts):
                    await websocket.close(code=WS_CLOSE_AUTH_FAILED, reason="Token expired")
                    return

                wait_timeout = 35.0
                if exp_ts is not None:
                    wait_timeout = max(0.05, min(wait_timeout, float(exp_ts) - now_ts))

                try:
                    incoming_text = await asyncio.wait_for(
                        websocket.receive_text(),
                        timeout=wait_timeout,
                    )
                except asyncio.TimeoutError:
                    continue

                with contextlib.suppress(Exception):
                    msg_obj = json.loads(incoming_text)
                    if isinstance(msg_obj, dict) and msg_obj.get("type") == "ping":
                        await self._send(websocket, {"type": "pong", "timestamp": time.time()})
        except WebSocketDisconnect:
            pass
        finally:
            self._clients.discard(websocket)

    async def _poll_loop(self) -> None:
        interval = max(1, int(settings.alarm_poll_hint_seconds))
        await asyncio.sleep(0.3)
        while True:
            try:
                await self._poll_once()
            except Exception:
                logger.exception("Alarm poll failed")
            await asyncio.sleep(interval)

    async def _poll_once(self) -> None:
        payload = await fetch_monitor_state_async()
        polled_at = time.time()
        with db_session() as db:
            state = build_alarm_state(db, payload, polled_at)
            self._tracker.count_poll(state)
            confirmed = self._tracker.confirmed_robots(state)
            self._record_events(db, confirmed, polled_at)
        state.fault_robot_ids = [robot.id for robot in confirmed]
        self.last_state = state
        await self._broadcast_state(state)

    def _record_events(self, db: Session, confirmed: list[AlarmRobot], polled_at: float) -> None:
        robots = self._tracker.unrecorded_robots(confirmed)
        if not robots:
            return
        try:
            record_alarm_events(db, robots, polled_at)
        except SQLAlchemyError:
            logger.exception("Save alarm events failed")
            return
        self._tracker.mark_recorded(robots)

    async def _apply_settings(self, settings_row: AlarmSettingsResponse) -> None:
        if not settings_row.alarm_enabled:
            self._tracker.reset()
        if self.last_state is None:
            return
        state = self.last_state.model_copy(
            update={
                "alarm_enabled": settings_row.alarm_enabled,
                "confirm_polls": settings_row.confirm_polls,
            }
        )
        state.fault_robot_ids = [robot.id for robot in self._tracker.confirmed_robots(state)]
        self.last_state = state
        await self._broadcast_state(state)

    async def _broadcast_state(self, state: AlarmStateResponse) -> None:
        stale: list[WebSocket] = []
        for websocket in list(self._clients):
            ok = await self._send_state(websocket, state)
            if not ok:
                stale.append(websocket)
        for websocket in stale:
            self._clients.discard(websocket)

    async def _send_state(self, websocket: WebSocket, state: AlarmStateResponse) -> bool:
        payload = state.model_dump()
        payload["type"] = "alarm_state"
        return await self._send(websocket, payload)

    async def _send(self, websocket: WebSocket, payload: dict[str, Any]) -> bool:
        try:
            await asyncio.wait_for(
                websocket.send_text(json.dumps(payload)),
                timeout=SEND_TIMEOUT_SECONDS,
            )
            return True
        except Exception:
            return False


alarm_hub = AlarmHub()
