import asyncio
from contextlib import asynccontextmanager
from typing import Any, Optional

import httpx
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from alarm_db import get_settings, init_db, update_alarm_enabled
from snapshot import build_safe_snapshot, clone_snapshot, slim_robots

POLL_SECONDS = 5
POLL_TIMEOUT_SECONDS = 3
MONITOR_STATE_URL = "http://127.0.0.1:8000/api/state"

clients: set[WebSocket] = set()
monitor_snapshot: dict[str, Any] = build_safe_snapshot()
last_alarm_state: Optional[dict[str, Any]] = None
poll_task: Optional[asyncio.Task] = None


class AlarmSettingsUpdate(BaseModel):
    alarm_enabled: bool


async def broadcast(payload: dict[str, Any]) -> None:
    stale = []
    for client in list(clients):
        try:
            await client.send_json(payload)
        except Exception:
            stale.append(client)
    for client in stale:
        clients.discard(client)


def build_alarm_state(
    *,
    monitor_ok: bool,
    robots: list[dict[str, Any]],
    polled_at: float,
) -> dict[str, Any]:
    settings = get_settings()
    return {
        "type": "alarm_state",
        "alarm_enabled": settings["alarm_enabled"],
        "confirm_polls": settings["confirm_polls"],
        "monitor_ok": monitor_ok,
        "polled_at": polled_at,
        "robots": robots if monitor_ok else [],
    }


async def poll_monitor_once() -> dict[str, Any]:
    loop = asyncio.get_running_loop()
    polled_at = loop.time()
    try:
        async with httpx.AsyncClient(timeout=POLL_TIMEOUT_SECONDS) as client:
            response = await client.get(MONITOR_STATE_URL)
            response.raise_for_status()
            payload = response.json()
        if not isinstance(payload, dict):
            raise ValueError("monitor payload must be an object")
        state = build_alarm_state(
            monitor_ok=True,
            robots=slim_robots(payload),
            polled_at=polled_at,
        )
    except (httpx.HTTPError, ValueError):
        state = build_alarm_state(
            monitor_ok=False,
            robots=[],
            polled_at=polled_at,
        )
    return state


async def poll_loop() -> None:
    global last_alarm_state
    await asyncio.sleep(0.3)
    while True:
        last_alarm_state = await poll_monitor_once()
        await broadcast(last_alarm_state)
        await asyncio.sleep(POLL_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global poll_task
    init_db()
    poll_task = asyncio.create_task(poll_loop())
    try:
        yield
    finally:
        if poll_task:
            poll_task.cancel()
            try:
                await poll_task
            except asyncio.CancelledError:
                pass


app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/state")
async def get_monitor_state():
    return clone_snapshot(monitor_snapshot)


@app.post("/api/mock/state")
async def set_mock_state(payload: dict[str, Any]):
    robots = payload.get("robots")
    if not isinstance(robots, list):
        raise HTTPException(status_code=400, detail="robots must be a list")
    global monitor_snapshot
    monitor_snapshot = clone_snapshot(payload)
    return {"ok": True, "robots": len(robots)}


@app.get("/api/alarm/settings")
async def read_alarm_settings():
    return get_settings()


@app.patch("/api/alarm/settings")
async def patch_alarm_settings(body: AlarmSettingsUpdate):
    return update_alarm_enabled(body.alarm_enabled)


@app.websocket("/ws")
async def alarm_socket(websocket: WebSocket):
    await websocket.accept()
    clients.add(websocket)
    if last_alarm_state is not None:
        await websocket.send_json(last_alarm_state)
    else:
        await websocket.send_json(
            build_alarm_state(monitor_ok=True, robots=slim_robots(monitor_snapshot), polled_at=0)
        )
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        clients.discard(websocket)
