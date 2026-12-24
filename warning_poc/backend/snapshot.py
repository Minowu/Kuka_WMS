from copy import deepcopy
from typing import Any

ROBOT_IDS = [str(robot_id) for robot_id in range(1001, 1013)]


def _robot(robot_id: str, status: str, info: str) -> dict[str, Any]:
    return {
        "id": robot_id,
        "kuka": {
            "status": status,
            "connection": "CONNECTED",
            "info": info,
        },
    }


def build_safe_snapshot() -> dict[str, Any]:
    return {
        "poll": 5,
        "sources": {"kuka": {"ok": True, "age": 0}},
        "robots": [
            _robot(robot_id, "IDLE", "[Idle]")
            for robot_id in ROBOT_IDS
        ],
    }


def clone_snapshot(snapshot: dict[str, Any]) -> dict[str, Any]:
    return deepcopy(snapshot)


def slim_robots(snapshot: dict[str, Any]) -> list[dict[str, Any]]:
    robots = []
    for raw in snapshot.get("robots") or []:
        if not isinstance(raw, dict):
            continue
        robot_id = str(raw.get("id") or "").strip()
        if not robot_id:
            continue
        kuka = raw.get("kuka")
        if not isinstance(kuka, dict):
            robots.append(
                {
                    "id": robot_id,
                    "status": None,
                    "connection": None,
                    "info": None,
                }
            )
            continue
        status = kuka.get("status")
        robots.append(
            {
                "id": robot_id,
                "status": str(status).strip() if status else None,
                "connection": kuka.get("connection"),
                "info": kuka.get("info"),
            }
        )
    return robots
